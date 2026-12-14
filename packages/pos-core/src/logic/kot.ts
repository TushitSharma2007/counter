// KOTs (kitchen order tickets): what the counter sends to whoever makes the order, before or
// with the bill. A running order is the bill-to-be; its KOTs are the tickets sent for it.
// Pure: ids, time and the KOT counter are passed in.
import type { Approver, Cart, CartLine } from './cart.ts';
import type { Channel } from './channel.ts';
import { businessDate } from './order.ts';

/** Where a ticket is in the kitchen. Cancelled is set by the counter, the rest by the kitchen. */
export type KitchenStatus = 'new' | 'preparing' | 'ready' | 'served';

export interface KotItem {
  /** The bill line it came from (same item + size + add-ons). */
  key: string;
  itemId: string;
  name: string;
  variant?: { id: string; name: string };
  modifiers: { id: string; name: string; pricePaise: number }[];
  unitPaise: number;
  taxRateBp: number;
  qty: number;
  note?: string;
}

/** A change to a ticket after it was sent: who, when, why, and the quantities taken off. */
export interface KotChange {
  at: string;
  by: { membershipId: string | null; name: string };
  reason: string;
  /** Manager who approved it, for a ticket the kitchen had already made. */
  approvedBy?: Approver;
  removed: { key: string; name: string; qty: number }[];
}

export interface Kot {
  id: string;
  orderId: string;
  deviceId: string;
  deviceCode: string;
  outletId: string;
  businessDate: string;
  /** Running number on this device for the business day: KOT 1, 2, 3… */
  seq: number;
  createdAt: string;
  createdBy: { membershipId: string | null; name: string };
  items: KotItem[];
  /** Goes up by one with every change from a counter; the server keeps the highest. */
  version: number;
  cancelled: boolean;
  changes: KotChange[];
  /** As the kitchen last reported it (the counter never sets this). */
  kitchenStatus: KitchenStatus;
}

/** The order header the kitchen and other counters see. */
export interface RunningOrderHeader {
  id: string;
  outletId: string;
  /** Where it was opened. */
  deviceId: string;
  orderType: Cart['orderType'];
  table: string | null;
  customerPhone: string | null;
  customerName?: string | null;
  /** An advance order: when the customer collects it. */
  scheduledFor?: string | null;
  note?: string | null;
  /** Came through Zomato or Swiggy, with their order ID. */
  channel?: Channel | null;
  channelOrderId?: string | null;
  openedAt: string;
  openedBy: { membershipId: string | null; name: string };
  status: 'open' | 'billed' | 'cancelled';
  cancelReason?: string;
  /** Goes up with every change to the header. */
  rev: number;
}

/** Bill lines (or the part of them) not yet sent to the kitchen. */
export function unsentItems(cart: Cart): KotItem[] {
  const sent = cart.sent ?? {};
  return cart.lines.flatMap((line) => {
    const qty = line.qty - (sent[line.key] ?? 0);
    return qty > 0 ? [toKotItem(line, qty)] : [];
  });
}

function toKotItem(line: CartLine, qty: number): KotItem {
  return {
    key: line.key,
    itemId: line.itemId,
    name: line.name,
    ...(line.variant ? { variant: line.variant } : {}),
    modifiers: line.modifiers.map((m) => ({ id: m.id, name: m.name, pricePaise: m.pricePaise })),
    unitPaise: line.unitPaise,
    taxRateBp: line.taxRateBp,
    qty,
    ...(line.note?.trim() ? { note: line.note.trim() } : {}),
  };
}

export interface BuildKotInput {
  cart: Cart;
  orderId: string;
  device: { id: string; code: string };
  outletId: string;
  by: Kot['createdBy'];
  /** The next KOT number on this device for the business day. */
  seq: number;
  now: string;
  dayCloseHour?: number;
  /** The counter's open day (its drawer); the clock and dayCloseHour decide when there is none. */
  businessDay?: string;
  newId: () => string;
}

/** A ticket for everything on the bill not sent yet. Throws when there is nothing new. */
export function buildKot(input: BuildKotInput): Kot {
  const items = unsentItems(input.cart);
  if (items.length === 0) throw new RangeError('Nothing new to send to the kitchen');
  return {
    id: input.newId(),
    orderId: input.orderId,
    deviceId: input.device.id,
    deviceCode: input.device.code,
    outletId: input.outletId,
    businessDate: input.businessDay ?? businessDate(input.now, input.dayCloseHour),
    seq: input.seq,
    createdAt: input.now,
    createdBy: input.by,
    items,
    version: 1,
    cancelled: false,
    changes: [],
    kitchenStatus: 'new',
  };
}

/** Quantities on live (not cancelled) tickets, by bill line. */
export function sentQuantities(kots: Kot[]): Record<string, number> {
  const sent: Record<string, number> = {};
  for (const kot of kots) {
    if (kot.cancelled) continue;
    for (const item of kot.items) sent[item.key] = (sent[item.key] ?? 0) + item.qty;
  }
  return sent;
}

/** A ticket already made (or being handed over) needs a manager to take anything off it. */
export function kotNeedsApproval(kot: Kot): boolean {
  return kot.kitchenStatus === 'ready' || kot.kitchenStatus === 'served';
}

export interface TakeOff {
  key: string;
  qty: number;
  reason: string;
  by: KotChange['by'];
  at: string;
  approvedBy?: Approver;
}

/**
 * Takes `qty` of one bill line off the tickets it was sent on, newest ticket first. Returns only
 * the tickets that changed (version up by one, change recorded); a ticket left empty is cancelled.
 * Throws when the tickets don't hold that many.
 */
export function takeOffKots(kots: Kot[], off: TakeOff): Kot[] {
  if (off.qty <= 0 || !Number.isInteger(off.qty)) throw new RangeError('Quantity must be whole');
  if (off.reason.trim().length < 3) throw new RangeError('Say why');
  if ((sentQuantities(kots)[off.key] ?? 0) < off.qty) {
    throw new RangeError('The kitchen tickets don’t have that many');
  }
  let left = off.qty;
  const changed: Kot[] = [];
  const newestFirst = [...kots].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  for (const kot of newestFirst) {
    if (left === 0) break;
    if (kot.cancelled) continue;
    const item = kot.items.find((i) => i.key === off.key);
    if (!item) continue;
    const take = Math.min(item.qty, left);
    left -= take;
    const items = kot.items
      .map((i) => (i.key === off.key ? { ...i, qty: i.qty - take } : i))
      .filter((i) => i.qty > 0);
    changed.push({
      ...kot,
      items: items.length > 0 ? items : kot.items,
      cancelled: items.length === 0,
      version: kot.version + 1,
      changes: [
        ...kot.changes,
        {
          at: off.at,
          by: off.by,
          reason: off.reason.trim(),
          ...(off.approvedBy ? { approvedBy: off.approvedBy } : {}),
          removed: [{ key: item.key, name: item.name, qty: take }],
        },
      ],
    });
  }
  return changed;
}

/** Cancels a whole ticket (everything on it), with the reason. */
export function cancelKot(
  kot: Kot,
  change: Omit<KotChange, 'removed' | 'reason'> & { reason: string },
): Kot {
  if (kot.cancelled) return kot;
  if (change.reason.trim().length < 3) throw new RangeError('Say why');
  return {
    ...kot,
    cancelled: true,
    version: kot.version + 1,
    changes: [
      ...kot.changes,
      {
        ...change,
        reason: change.reason.trim(),
        removed: kot.items.map((i) => ({ key: i.key, name: i.name, qty: i.qty })),
      },
    ],
  };
}

/** The bill for a running order another counter opened: its tickets, merged back into lines. */
export function cartFromKots(header: RunningOrderHeader, kots: Kot[]): Cart {
  const lines = new Map<string, CartLine>();
  for (const kot of [...kots].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    if (kot.cancelled) continue;
    for (const item of kot.items) {
      const existing = lines.get(item.key);
      if (existing) {
        lines.set(item.key, { ...existing, qty: existing.qty + item.qty });
        continue;
      }
      lines.set(item.key, {
        key: item.key,
        itemId: item.itemId,
        name: item.name,
        ...(item.variant ? { variant: item.variant } : {}),
        modifiers: item.modifiers,
        unitPaise: item.unitPaise,
        taxRateBp: item.taxRateBp,
        qty: item.qty,
        ...(item.note ? { note: item.note } : {}),
      });
    }
  }
  return {
    lines: [...lines.values()],
    orderType: header.orderType,
    customerPhone: header.customerPhone ?? '',
    ...(header.customerName ? { customerName: header.customerName } : {}),
    paymentMode: 'cash',
    table: header.table ?? '',
    orderId: header.id,
    sent: sentQuantities(kots),
    ...(header.channel ? { channel: header.channel } : {}),
    ...(header.channelOrderId ? { channelOrderId: header.channelOrderId } : {}),
  };
}

/** What the kitchen does next with a ticket, and what to call it. */
export function nextKitchenStatus(
  status: KitchenStatus,
  orderType: Cart['orderType'],
): { status: KitchenStatus; label: string } | null {
  switch (status) {
    case 'new':
      return { status: 'preparing', label: 'Start preparing' };
    case 'preparing':
      return { status: 'ready', label: 'Mark ready' };
    case 'ready':
      return { status: 'served', label: orderType === 'dine_in' ? 'Served' : 'Handed over' };
    case 'served':
      return null;
  }
}

/** Whole minutes since a ticket was sent, for the kitchen's timers. */
export function minutesSince(iso: string, nowMs: number): number {
  return Math.max(0, Math.floor((nowMs - Date.parse(iso)) / 60_000));
}

/**
 * This device's tickets for an order with the server's: the highest counter version wins (another
 * counter may have changed one), the kitchen's progress always comes from the server, and tickets
 * another counter added are included. Oldest first.
 */
export function mergeKots(local: Kot[], server: Kot[]): Kot[] {
  const byId = new Map<string, Kot>();
  for (const kot of local) byId.set(kot.id, kot);
  for (const kot of server) {
    const mine = byId.get(kot.id);
    if (!mine || kot.version > mine.version) byId.set(kot.id, kot);
    else byId.set(kot.id, { ...mine, kitchenStatus: kot.kitchenStatus });
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * The bill to put back on screen for a running order: what its tickets hold, plus anything this
 * device had added but not sent yet, keeping its notes and discounts.
 */
export function resumeCart(header: RunningOrderHeader, kots: Kot[], draft?: Cart): Cart {
  const base = cartFromKots(header, kots);
  if (!draft) return base;
  const draftSent = draft.sent ?? {};
  const lines = base.lines.map((line) => {
    const mine = draft.lines.find((l) => l.key === line.key);
    if (!mine) return line;
    const extra = Math.max(0, mine.qty - (draftSent[line.key] ?? 0));
    return {
      ...line,
      qty: line.qty + extra,
      ...(mine.note ? { note: mine.note } : {}),
      ...(mine.discount ? { discount: mine.discount } : {}),
    };
  });
  for (const mine of draft.lines) {
    if (lines.some((l) => l.key === mine.key)) continue;
    const extra = mine.qty - (draftSent[mine.key] ?? 0);
    if (extra > 0) lines.push({ ...mine, qty: extra });
  }
  return {
    ...base,
    lines,
    customerPhone: draft.customerPhone || base.customerPhone,
    ...(draft.customerName ? { customerName: draft.customerName } : {}),
    paymentMode: draft.paymentMode,
    ...(draft.billDiscount ? { billDiscount: draft.billDiscount } : {}),
    ...(draft.discountApprovedBy ? { discountApprovedBy: draft.discountApprovedBy } : {}),
  };
}
