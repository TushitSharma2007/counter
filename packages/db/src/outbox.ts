// The offline outbox (CLAUDE.md §7). Every paid bill is written here first, numbered in the same
// IndexedDB transaction, then sent to the server in the background. Billing never waits for the
// network. A bill the server refuses is kept and marked for attention, never dropped.
import {
  formatBillNumber,
  type Cart,
  type CashMovement,
  type Kot,
  type OrderPayload,
  type Receipt,
  type RunningOrderHeader,
  type ShiftClose,
  type ShiftEvent,
  type ShiftOpen,
} from '@repo/pos-core';
import { Dexie, type EntityTable } from 'dexie';
import type { Json } from '@repo/types';
import type { Db } from './client.ts';

export type SyncStatus = 'queued' | 'synced' | 'failed';

export interface VoidRequest {
  reason: string;
  approvedBy: string;
  approvedByName: string;
  at: string;
  status: SyncStatus;
  error?: string;
}

/** A paid bill's payments corrected (approved by a manager). The bill itself is never changed. */
export interface PaymentChange {
  payments: OrderPayload['payments'];
  /** Put on due a bill that had no customer number: who it is on. */
  customer?: { phone: string; name: string };
  reason: string;
  approvedBy: string;
  approvedByName: string;
  at: string;
  status: SyncStatus;
  error?: string;
}

export interface StoredBill {
  id: string;
  deviceId: string;
  payload: OrderPayload;
  status: SyncStatus;
  attempts: number;
  error?: string;
  createdAt: string;
  syncedAt?: string;
  void?: VoidRequest;
  paymentChange?: PaymentChange;
}

/** How a bill stands paid now: corrected payments if any, else as billed. */
export function effectivePayments(bill: StoredBill): OrderPayload['payments'] {
  return bill.paymentChange?.payments ?? bill.payload.payments;
}

/** A counter tablet's cash drawer for a day, as the tablet keeps it. */
export interface StoredShift {
  id: string;
  deviceId: string;
  open: ShiftOpen;
  movements: CashMovement[];
  close?: ShiftClose;
  /** 1 while open, 0 once closed (IndexedDB can't index booleans). */
  isOpen: 0 | 1;
}

/** One drawer entry for the server. Sent in the order they happened. */
export interface StoredShiftEvent {
  id: string;
  deviceId: string;
  shiftId: string;
  at: string;
  event: ShiftEvent;
  status: SyncStatus;
  error?: string;
}

/**
 * A running order as this device keeps it: the order, its kitchen tickets, and the bill on screen
 * (with discounts and anything not sent yet). Sent to the server as a whole, whenever it changes.
 */
export interface StoredRunningOrder {
  id: string;
  /** The device keeping it here (it may have been opened on another one). */
  deviceId: string;
  header: RunningOrderHeader;
  kots: Kot[];
  cart: Cart;
  /** Goes up with every change here; the server copy is current once it reaches `syncedRev`. */
  localRev: number;
  syncedRev: number;
  status: SyncStatus;
  error?: string;
  updatedAt: string;
  /** 1 while open, 0 once billed or cancelled (IndexedDB can't index booleans). */
  isOpen: 0 | 1;
}

/** A due paid back, an advance, or an advance given back: queued like a bill. */
export interface StoredReceipt {
  id: string;
  deviceId: string;
  receipt: Receipt;
  status: SyncStatus;
  error?: string;
}

/** Something the server refused, kept here until someone sorts it out. */
export interface SyncProblem {
  kind: 'bill' | 'void' | 'payment' | 'order' | 'receipt' | 'drawer';
  id: string;
  deviceId: string;
  /** What it is: a bill number, KOT 3, or empty. */
  ref: string;
  amountPaise?: number;
  at: string;
  error: string;
  /** Its number was already taken on the server: trying again as it is can never work. */
  numberTaken: boolean;
}

const numberTaken = (error: string | undefined) =>
  /duplicate key|unique constraint/i.test(error ?? '');

interface Counter {
  /** `${deviceId}:${financialYear}` */
  key: string;
  last: number;
}

class OutboxDb extends Dexie {
  bills!: EntityTable<StoredBill, 'id'>;
  counters!: EntityTable<Counter, 'key'>;
  shifts!: EntityTable<StoredShift, 'id'>;
  shiftEvents!: EntityTable<StoredShiftEvent, 'id'>;
  runningOrders!: EntityTable<StoredRunningOrder, 'id'>;
  receipts!: EntityTable<StoredReceipt, 'id'>;

  constructor(name: string) {
    super(name);
    this.version(1).stores({
      bills: 'id, deviceId, status, createdAt',
      counters: 'key',
    });
    this.version(2).stores({
      shifts: 'id, [deviceId+isOpen]',
      shiftEvents: 'id, deviceId, at',
    });
    this.version(3).stores({
      runningOrders: 'id, deviceId, [deviceId+isOpen], status',
    });
    this.version(4).stores({
      receipts: 'id, deviceId, receipt.shiftId, receipt.orderId',
    });
  }
}

export class Outbox {
  readonly store: OutboxDb;

  constructor(name = 'counter-outbox') {
    this.store = new OutboxDb(name);
  }

  /**
   * Numbers a bill and queues it, in one transaction, so two quick bills can never share a
   * number. `build` gets the next number in this device's series.
   */
  async addBill(
    deviceId: string,
    financialYear: string,
    build: (seq: number) => OrderPayload,
  ): Promise<StoredBill> {
    return this.store.transaction('rw', this.store.bills, this.store.counters, async () => {
      const key = `${deviceId}:${financialYear}`;
      const last = (await this.store.counters.get(key))?.last ?? 0;
      const payload = build(last + 1);
      if (payload.billSeq !== last + 1) throw new Error('Bill built with the wrong number');
      await this.store.counters.put({ key, last: last + 1 });
      const bill: StoredBill = {
        id: payload.id,
        deviceId,
        payload,
        status: 'queued',
        attempts: 0,
        createdAt: payload.createdAt,
      };
      await this.store.bills.add(bill);
      return bill;
    });
  }

  /** Several bills numbered one after another, all or none (a table split by person). */
  async addBills(
    deviceId: string,
    financialYear: string,
    builds: ((seq: number) => OrderPayload)[],
  ): Promise<StoredBill[]> {
    return this.store.transaction('rw', this.store.bills, this.store.counters, async () => {
      const bills: StoredBill[] = [];
      for (const build of builds) bills.push(await this.addBill(deviceId, financialYear, build));
      return bills;
    });
  }

  /** After the server says where this device's series got to (e.g. storage was wiped). */
  async catchUpCounter(deviceId: string, financialYear: string, serverLast: number): Promise<void> {
    await this.store.transaction('rw', this.store.counters, async () => {
      const key = `${deviceId}:${financialYear}`;
      const last = (await this.store.counters.get(key))?.last ?? 0;
      if (serverLast > last) await this.store.counters.put({ key, last: serverLast });
    });
  }

  /**
   * Numbers a KOT on this device for its business day and saves it with its running order, in one
   * transaction. `build` gets the next KOT number and returns the order as it should be stored.
   */
  async sendKot(
    deviceId: string,
    businessDate: string,
    build: (seq: number) => {
      order: Omit<StoredRunningOrder, 'localRev' | 'syncedRev' | 'status' | 'isOpen' | 'deviceId'>;
      kot: Kot;
    },
  ): Promise<{ order: StoredRunningOrder; kot: Kot }> {
    return this.store.transaction('rw', this.store.runningOrders, this.store.counters, async () => {
      const key = `kot:${deviceId}:${businessDate}`;
      const last = (await this.store.counters.get(key))?.last ?? 0;
      const { order, kot } = build(last + 1);
      if (kot.seq !== last + 1) throw new Error('KOT built with the wrong number');
      await this.store.counters.put({ key, last: last + 1 });
      const stored = await this.putRunningOrder(deviceId, order);
      return { order: stored, kot };
    });
  }

  /** Saves a running order's latest state here and queues it for the server. */
  async saveRunningOrder(
    deviceId: string,
    order: Omit<StoredRunningOrder, 'localRev' | 'syncedRev' | 'status' | 'isOpen' | 'deviceId'>,
  ): Promise<StoredRunningOrder> {
    return this.store.transaction('rw', this.store.runningOrders, () =>
      this.putRunningOrder(deviceId, order),
    );
  }

  private async putRunningOrder(
    deviceId: string,
    order: Omit<StoredRunningOrder, 'localRev' | 'syncedRev' | 'status' | 'isOpen' | 'deviceId'>,
  ): Promise<StoredRunningOrder> {
    const existing = await this.store.runningOrders.get(order.id);
    const stored: StoredRunningOrder = {
      ...order,
      deviceId,
      localRev: (existing?.localRev ?? 0) + 1,
      syncedRev: existing?.syncedRev ?? 0,
      status: 'queued',
      isOpen: order.header.status === 'open' ? 1 : 0,
    };
    await this.store.runningOrders.put(stored);
    return stored;
  }

  async runningOrder(id: string): Promise<StoredRunningOrder | undefined> {
    return this.store.runningOrders.get(id);
  }

  /** This device's open running orders, oldest first. */
  async openRunningOrders(deviceId: string): Promise<StoredRunningOrder[]> {
    const open = await this.store.runningOrders.where({ deviceId, isOpen: 1 }).toArray();
    return open.sort((a, b) => a.header.openedAt.localeCompare(b.header.openedAt));
  }

  /** Orders closed on this device lately (the server's copy may still say open until they sync). */
  async closedRunningIds(deviceId: string, sinceIso: string): Promise<string[]> {
    const closed = await this.store.runningOrders.where({ deviceId, isOpen: 0 }).toArray();
    return closed.filter((o) => o.updatedAt >= sinceIso || o.status !== 'synced').map((o) => o.id);
  }

  /** After the server says where this device's KOT numbers got to today. */
  async catchUpKotCounter(
    deviceId: string,
    businessDate: string,
    serverLast: number,
  ): Promise<void> {
    await this.store.transaction('rw', this.store.counters, async () => {
      const key = `kot:${deviceId}:${businessDate}`;
      const last = (await this.store.counters.get(key))?.last ?? 0;
      if (serverLast > last) await this.store.counters.put({ key, last: serverLast });
    });
  }

  /** Money taken (or an advance given back); syncs before bills, so a bill finds its advance. */
  async addReceipt(receipt: Receipt): Promise<StoredReceipt> {
    const stored: StoredReceipt = {
      id: receipt.id,
      deviceId: receipt.deviceId,
      receipt,
      status: 'queued',
    };
    await this.store.receipts.add(stored);
    return stored;
  }

  /** Receipts that went into a drawer. */
  async shiftReceipts(shiftId: string): Promise<Receipt[]> {
    const rows = await this.store.receipts.where('receipt.shiftId').equals(shiftId).toArray();
    return rows.map((r) => r.receipt);
  }

  /** Advances (and refunds) taken on this device for an order. */
  async orderReceipts(orderId: string): Promise<Receipt[]> {
    const rows = await this.store.receipts.where('receipt.orderId').equals(orderId).toArray();
    return rows.map((r) => r.receipt);
  }

  /** Every advance (and refund) taken on this device, for its running orders. */
  async advances(deviceId: string): Promise<Receipt[]> {
    const rows = await this.store.receipts.where('deviceId').equals(deviceId).toArray();
    return rows.map((r) => r.receipt).filter((r) => r.kind !== 'due');
  }

  /** Dues paid back on these devices, synced or still waiting. */
  async dueReceipts(deviceIds: string[]): Promise<StoredReceipt[]> {
    const rows = await this.store.receipts.where('deviceId').anyOf(deviceIds).toArray();
    return rows.filter((r) => r.receipt.kind === 'due');
  }

  async requestVoid(billId: string, request: Omit<VoidRequest, 'status'>): Promise<void> {
    await this.store.bills.update(billId, { void: { ...request, status: 'queued' } });
  }

  async changePayments(billId: string, change: Omit<PaymentChange, 'status'>): Promise<void> {
    const bill = await this.store.bills.get(billId);
    const customer = change.customer && !bill?.payload.customerPhone ? change.customer : undefined;
    await this.store.bills.update(billId, {
      paymentChange: { ...change, status: 'queued' },
      // The bill carries the customer from now on, here as on the server.
      ...(bill && customer
        ? {
            payload: {
              ...bill.payload,
              customerPhone: customer.phone,
              customerName: customer.name,
            },
          }
        : {}),
    });
  }

  async get(billId: string): Promise<StoredBill | undefined> {
    return this.store.bills.get(billId);
  }

  /** This device's bills, newest first. */
  async recent(deviceId: string, limit = 100): Promise<StoredBill[]> {
    return this.store.bills
      .where('deviceId')
      .equals(deviceId)
      .reverse()
      .sortBy('createdAt')
      .then((b) => b.slice(0, limit));
  }

  /** Bills, voids or drawer entries still to reach the server. */
  async pending(deviceId: string): Promise<{ queued: number; failed: number }> {
    const bills = await this.store.bills.where('deviceId').equals(deviceId).toArray();
    const events = await this.store.shiftEvents.where('deviceId').equals(deviceId).toArray();
    const orders = await this.store.runningOrders.where('deviceId').equals(deviceId).toArray();
    const receipts = await this.store.receipts.where('deviceId').equals(deviceId).toArray();
    return {
      queued:
        bills.filter(
          (b) =>
            b.status === 'queued' ||
            b.void?.status === 'queued' ||
            b.paymentChange?.status === 'queued',
        ).length +
        events.filter((e) => e.status === 'queued').length +
        // A paid order's tickets go with its bill: count it once, as the bill.
        orders.filter((o) => o.status === 'queued' && o.isOpen === 1).length +
        receipts.filter((r) => r.status === 'queued').length,
      failed:
        bills.filter(
          (b) =>
            b.status === 'failed' ||
            b.void?.status === 'failed' ||
            b.paymentChange?.status === 'failed',
        ).length +
        events.filter((e) => e.status === 'failed').length +
        orders.filter((o) => o.status === 'failed').length +
        receipts.filter((r) => r.status === 'failed').length,
    };
  }

  /** Every device with anything kept in this browser. */
  async deviceIds(): Promise<string[]> {
    const { bills, shiftEvents, runningOrders, receipts } = this.store;
    const keys = await Promise.all(
      [bills, shiftEvents, runningOrders, receipts].map((t) => t.orderBy('deviceId').uniqueKeys()),
    );
    return [...new Set(keys.flat().map(String))];
  }

  /** What the server refused from these devices, newest first. */
  async problems(deviceIds: string[]): Promise<SyncProblem[]> {
    const found: SyncProblem[] = [];
    const add = (p: Omit<SyncProblem, 'error' | 'numberTaken'>, error: string | undefined) => {
      found.push({ ...p, error: error ?? '', numberTaken: numberTaken(error) });
    };
    for (const b of await this.store.bills.where('deviceId').anyOf(deviceIds).toArray()) {
      const base = {
        id: b.id,
        deviceId: b.deviceId,
        ref: b.payload.billNumber,
        amountPaise: b.payload.totals.totalPaise,
      };
      if (b.status === 'failed') add({ ...base, kind: 'bill', at: b.createdAt }, b.error);
      if (b.void?.status === 'failed') add({ ...base, kind: 'void', at: b.void.at }, b.void.error);
      if (b.paymentChange?.status === 'failed')
        add({ ...base, kind: 'payment', at: b.paymentChange.at }, b.paymentChange.error);
    }
    for (const o of await this.store.runningOrders.where('deviceId').anyOf(deviceIds).toArray()) {
      if (o.status !== 'failed') continue;
      const ref = o.kots.map((k) => `KOT ${String(k.seq)}`).join(', ');
      add({ kind: 'order', id: o.id, deviceId: o.deviceId, ref, at: o.updatedAt }, o.error);
    }
    for (const r of await this.store.receipts.where('deviceId').anyOf(deviceIds).toArray()) {
      if (r.status !== 'failed') continue;
      const { amountPaise, at } = r.receipt;
      add({ kind: 'receipt', id: r.id, deviceId: r.deviceId, ref: '', amountPaise, at }, r.error);
    }
    for (const e of await this.store.shiftEvents.where('deviceId').anyOf(deviceIds).toArray()) {
      if (e.status !== 'failed') continue;
      add({ kind: 'drawer', id: e.id, deviceId: e.deviceId, ref: '', at: e.at }, e.error);
    }
    return found.sort((a, b) => b.at.localeCompare(a.at));
  }

  /** Puts something the server refused back in the queue, as it is. */
  async retry({ kind, id }: Pick<SyncProblem, 'kind' | 'id'>): Promise<void> {
    if (kind === 'bill') await this.store.bills.update(id, { status: 'queued' });
    else if (kind === 'order') await this.store.runningOrders.update(id, { status: 'queued' });
    else if (kind === 'receipt') await this.store.receipts.update(id, { status: 'queued' });
    else if (kind === 'drawer') await this.store.shiftEvents.update(id, { status: 'queued' });
    else {
      const bill = await this.store.bills.get(id);
      if (kind === 'void' && bill?.void)
        await this.store.bills.update(id, { void: { ...bill.void, status: 'queued' } });
      if (kind === 'payment' && bill?.paymentChange)
        await this.store.bills.update(id, {
          paymentChange: { ...bill.paymentChange, status: 'queued' },
        });
    }
  }

  /**
   * A bill whose number the server already had: the next number in this device's own series. Only
   * for a bill the server refused, so it was never in the books under the old number.
   */
  async renumberBill(
    id: string,
    device: { id: string; code: string },
    outlet: { id: string; code: string },
  ): Promise<StoredBill> {
    return this.store.transaction('rw', this.store.bills, this.store.counters, async () => {
      const bill = await this.store.bills.get(id);
      if (bill?.status !== 'failed') throw new Error('Only a bill the server refused');
      if (bill.payload.outletId !== outlet.id) throw new Error('That bill is from another outlet');
      const fy = bill.payload.financialYear;
      const key = `${device.id}:${fy}`;
      const seq = ((await this.store.counters.get(key))?.last ?? 0) + 1;
      await this.store.counters.put({ key, last: seq });
      const next: StoredBill = {
        ...bill,
        deviceId: device.id,
        status: 'queued',
        payload: {
          ...bill.payload,
          deviceId: device.id,
          billSeq: seq,
          billNumber: formatBillNumber(outlet.code, device.code, fy, seq),
        },
      };
      delete next.error;
      await this.store.bills.put(next);
      return next;
    });
  }

  /**
   * KOTs whose numbers the server already had: the next numbers in this device's own series.
   * `onServer` are the tickets that did arrive; those keep theirs.
   */
  async renumberKots(
    orderId: string,
    device: { id: string; code: string },
    onServer: string[],
  ): Promise<void> {
    await this.store.transaction('rw', this.store.runningOrders, this.store.counters, async () => {
      const order = await this.store.runningOrders.get(orderId);
      if (!order) return;
      const kots: Kot[] = [];
      for (const kot of order.kots) {
        if (onServer.includes(kot.id)) {
          kots.push(kot);
          continue;
        }
        const key = `kot:${device.id}:${kot.businessDate}`;
        const seq = ((await this.store.counters.get(key))?.last ?? 0) + 1;
        await this.store.counters.put({ key, last: seq });
        kots.push({ ...kot, deviceId: device.id, deviceCode: device.code, seq });
      }
      await this.store.runningOrders.update(orderId, {
        kots,
        status: 'queued',
        localRev: order.localRev + 1,
      });
    });
  }

  /** This tablet's open cash drawer, if the day has been started. */
  async openShift(deviceId: string): Promise<StoredShift | undefined> {
    return this.store.shifts.where({ deviceId, isOpen: 1 }).first();
  }

  /** The last day this tablet closed, e.g. to offer its counted cash as the next opening. */
  async lastClosedShift(deviceId: string): Promise<StoredShift | undefined> {
    const closed = await this.store.shifts.where({ deviceId, isOpen: 0 }).toArray();
    return closed.sort((a, b) => b.open.openedAt.localeCompare(a.open.openedAt))[0];
  }

  /** Bills made in a shift, oldest first. */
  async shiftBills(deviceId: string, shiftId: string): Promise<StoredBill[]> {
    const bills = await this.store.bills.where('deviceId').equals(deviceId).sortBy('createdAt');
    return bills.filter((b) => b.payload.shiftId === shiftId);
  }

  /** Starts the day. Refuses when this tablet already has a drawer open. */
  async startShift(open: ShiftOpen): Promise<StoredShift> {
    return this.store.transaction('rw', this.store.shifts, this.store.shiftEvents, async () => {
      if (await this.openShift(open.deviceId)) throw new Error('The day is already started');
      const shift: StoredShift = {
        id: open.id,
        deviceId: open.deviceId,
        open,
        movements: [],
        isOpen: 1,
      };
      await this.store.shifts.add(shift);
      await this.queueShiftEvent(open.deviceId, `${open.id}:open`, open.id, open.openedAt, {
        kind: 'open',
        shift: open,
      });
      return shift;
    });
  }

  async addCashMovement(deviceId: string, movement: CashMovement): Promise<StoredShift> {
    return this.store.transaction('rw', this.store.shifts, this.store.shiftEvents, async () => {
      const shift = await this.store.shifts.get(movement.shiftId);
      if (shift?.isOpen !== 1) throw new Error('No open day on this tablet');
      const next: StoredShift = { ...shift, movements: [...shift.movements, movement] };
      await this.store.shifts.put(next);
      await this.queueShiftEvent(deviceId, movement.id, shift.id, movement.at, {
        kind: 'cash',
        movement,
      });
      return next;
    });
  }

  async endShift(deviceId: string, close: ShiftClose): Promise<StoredShift> {
    return this.store.transaction('rw', this.store.shifts, this.store.shiftEvents, async () => {
      const shift = await this.store.shifts.get(close.shiftId);
      if (shift?.isOpen !== 1) throw new Error('No open day on this tablet');
      const closed: StoredShift = { ...shift, close, isOpen: 0 };
      await this.store.shifts.put(closed);
      await this.queueShiftEvent(deviceId, `${shift.id}:close`, shift.id, close.closedAt, {
        kind: 'close',
        close,
      });
      return closed;
    });
  }

  /**
   * A tablet whose storage was wiped picks up the open day the server already has. Does nothing
   * when the tablet has an open day of its own.
   */
  async adoptShift(open: ShiftOpen, movements: CashMovement[]): Promise<StoredShift | undefined> {
    return this.store.transaction('rw', this.store.shifts, async () => {
      if (await this.openShift(open.deviceId)) return undefined;
      if (await this.store.shifts.get(open.id)) return undefined;
      const shift: StoredShift = {
        id: open.id,
        deviceId: open.deviceId,
        open,
        movements,
        isOpen: 1,
      };
      await this.store.shifts.add(shift);
      return shift;
    });
  }

  private async queueShiftEvent(
    deviceId: string,
    id: string,
    shiftId: string,
    at: string,
    event: ShiftEvent,
  ): Promise<void> {
    await this.store.shiftEvents.add({ id, deviceId, shiftId, at, event, status: 'queued' });
  }
}

export interface SyncResult {
  sent: number;
  failed: number;
  /** True when the network went away part-way; try again later. */
  offline: boolean;
}

/** Errors with these codes are about the bill itself; retrying won't help. */
const PERMANENT = new Set(['22023', '23505', '28000', '42501', '22P02', '23514']);

/**
 * Sends queued bills, then queued voids, oldest first. Stops at the first network failure.
 * `secret` is a counter tablet's device key; personal phones sync with the signed-in login.
 */
export async function syncOutbox(
  db: Db,
  outbox: Outbox,
  deviceId: string,
  secret?: string,
): Promise<SyncResult> {
  const result: SyncResult = { sent: 0, failed: 0, offline: false };

  // Drawer entries first, oldest first: a day's open must reach the server before its cash.
  const events = await outbox.store.shiftEvents.where('deviceId').equals(deviceId).sortBy('at');
  const stuck = new Set(events.filter((e) => e.status === 'failed').map((e) => e.shiftId));
  for (const entry of events.filter((e) => e.status === 'queued')) {
    if (stuck.has(entry.shiftId)) continue; // the rest of that day waits behind the failed entry
    const { error } = await db.rpc('record_shift', {
      p: entry.event as unknown as Json, // plain JSON: ids, strings, numbers
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      return result;
    }
    if (error) {
      result.failed += 1;
      stuck.add(entry.shiftId);
      await outbox.store.shiftEvents.update(entry.id, { status: 'failed', error: error.message });
    } else {
      result.sent += 1;
      await outbox.store.shiftEvents.update(entry.id, { status: 'synced' });
    }
  }
  // Running orders (and their KOTs) before bills, so a bill finds its order already there.
  const orders = await outbox.store.runningOrders.where('deviceId').equals(deviceId).toArray();
  for (const order of orders.filter((o) => o.status === 'queued')) {
    const { error } = await db.rpc('save_running_order', {
      p: { deviceId, order: order.header, kots: order.kots, cart: order.cart } as unknown as Json,
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      return result;
    }
    if (error) result.failed += 1;
    else result.sent += 1;
    // Changed again while this was on its way: leave it queued for the next round.
    await outbox.store.transaction('rw', outbox.store.runningOrders, async () => {
      const now = await outbox.store.runningOrders.get(order.id);
      if (!now) return;
      if (error) {
        await outbox.store.runningOrders.update(order.id, {
          status: 'failed',
          error: error.message,
        });
      } else if (now.localRev === order.localRev) {
        await outbox.store.runningOrders.update(order.id, {
          status: 'synced',
          syncedRev: order.localRev,
        });
      }
    });
  }

  // Receipts before bills: a bill paid from an advance finds the advance already there.
  const receipts = await outbox.store.receipts.where('deviceId').equals(deviceId).toArray();
  for (const entry of receipts.filter((r) => r.status === 'queued')) {
    const { error } = await db.rpc('record_receipt', {
      p: entry.receipt as unknown as Json,
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      return result;
    }
    if (error) result.failed += 1;
    else result.sent += 1;
    await outbox.store.receipts.update(
      entry.id,
      error ? { status: 'failed', error: error.message } : { status: 'synced' },
    );
  }

  const all = await outbox.store.bills.where('deviceId').equals(deviceId).sortBy('createdAt');

  for (const bill of all.filter((b) => b.status === 'queued')) {
    const { error } = await db.rpc('upsert_order', {
      p: bill.payload as unknown as Json, // plain JSON: ids, strings, numbers
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      await outbox.store.bills.update(bill.id, { attempts: bill.attempts + 1 });
      return result;
    }
    if (error) {
      result.failed += 1;
      await outbox.store.bills.update(bill.id, {
        status: 'failed',
        error: error.message,
        attempts: bill.attempts + 1,
      });
    } else {
      result.sent += 1;
      await outbox.store.bills.update(bill.id, {
        status: 'synced',
        syncedAt: new Date().toISOString(),
        attempts: bill.attempts + 1,
      });
    }
  }

  const fresh = await outbox.store.bills.where('deviceId').equals(deviceId).toArray();
  for (const bill of fresh.filter(
    (b) => b.status === 'synced' && b.paymentChange?.status === 'queued',
  )) {
    const change = bill.paymentChange;
    if (!change) continue;
    const { error } = await db.rpc('change_payments', {
      p: {
        orderId: bill.id,
        deviceId,
        payments: change.payments,
        ...(change.customer ? { customer: change.customer } : {}),
        reason: change.reason,
        approvedBy: change.approvedBy,
        at: change.at,
      } as unknown as Json,
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      return result;
    }
    await outbox.store.bills.update(bill.id, {
      paymentChange: error
        ? { ...change, status: 'failed', error: error.message }
        : { ...change, status: 'synced' },
    });
    if (error) result.failed += 1;
    else result.sent += 1;
  }
  for (const bill of fresh.filter((b) => b.status === 'synced' && b.void?.status === 'queued')) {
    const request = bill.void;
    if (!request) continue;
    const { error } = await db.rpc('void_order', {
      p: {
        orderId: bill.id,
        deviceId,
        reason: request.reason,
        approvedBy: request.approvedBy,
        at: request.at,
      },
      ...(secret ? { p_secret: secret } : {}),
    });
    if (error && !PERMANENT.has(error.code)) {
      result.offline = true;
      return result;
    }
    await outbox.store.bills.update(bill.id, {
      void: error
        ? { ...request, status: 'failed', error: error.message }
        : { ...request, status: 'synced' },
    });
    if (error) result.failed += 1;
    else result.sent += 1;
  }
  return result;
}

/** Where the server says this device's series got to. */
export async function serverLastBillSeq(
  db: Db,
  deviceId: string,
  financialYear: string,
  secret?: string,
): Promise<number> {
  const { data, error } = await db.rpc('device_last_bill_seq', {
    p_device_id: deviceId,
    p_financial_year: financialYear,
    ...(secret ? { p_secret: secret } : {}),
  });
  if (error) throw error;
  return data;
}

/** The tickets of an order that reached the server. */
export async function kotsOnServer(db: Db, orderId: string): Promise<string[]> {
  const { data, error } = await db.from('kots').select('id').eq('order_id', orderId);
  if (error) throw error;
  return data.map((k) => k.id);
}

/** Where the server says this device's KOT numbers got to on a business day. */
export async function serverLastKotSeq(
  db: Db,
  deviceId: string,
  businessDate: string,
  secret?: string,
): Promise<number> {
  const { data, error } = await db.rpc('device_last_kot_seq', {
    p_device_id: deviceId,
    p_business_date: businessDate,
    ...(secret ? { p_secret: secret } : {}),
  });
  if (error) throw error;
  return data;
}

/** The open day the server has for this tablet, for a tablet whose storage was wiped. */
export async function serverOpenShift(
  db: Db,
  deviceId: string,
  secret?: string,
): Promise<{ open: ShiftOpen; movements: CashMovement[] } | null> {
  const { data, error } = await db.rpc('device_open_shift', {
    p_device_id: deviceId,
    ...(secret ? { p_secret: secret } : {}),
  });
  if (error) throw error;
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return null;
  const { movements, ...open } = data as unknown as ShiftOpen & { movements: CashMovement[] };
  return { open, movements };
}

/**
 * Tells the server what this device holds: entries waiting, entries refused (with the first few
 * reasons) and the open drawer's day, so a stuck counter shows on the owner's Home.
 */
export async function reportDeviceSync(
  db: Db,
  outbox: Outbox,
  deviceId: string,
  secret?: string,
): Promise<void> {
  const [{ queued, failed }, shift, problems] = await Promise.all([
    outbox.pending(deviceId),
    outbox.openShift(deviceId),
    outbox.problems([deviceId]),
  ]);
  const { error } = await db.rpc('report_device_sync', {
    p_device_id: deviceId,
    p: {
      queued,
      failed,
      openDay: shift?.open.businessDate ?? null,
      problems: problems.slice(0, 5).map((p) => p.error.slice(0, 200)),
    },
    ...(secret ? { p_secret: secret } : {}),
  });
  if (error) throw error;
}
