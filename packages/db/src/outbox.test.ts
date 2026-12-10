import 'fake-indexeddb/auto';
import type { OrderPayload, Receipt } from '@repo/pos-core';
import { describe, expect, it, vi } from 'vitest';
import type { Db } from './client.ts';
import { Outbox, syncOutbox } from './outbox.ts';

let dbCount = 0;
const fresh = () => new Outbox(`test-outbox-${++dbCount}`);

function payload(
  seq: number,
  id = `00000000-0000-7000-8000-${String(seq).padStart(12, '0')}`,
): OrderPayload {
  return {
    id,
    deviceId: 'device-1',
    outletId: 'outlet-1',
    financialYear: '2627',
    billSeq: seq,
    billNumber: `ARC-T1/2627/${String(seq).padStart(6, '0')}`,
    businessDate: '2026-11-10',
    createdAt: `2026-11-10T06:00:${String(seq).padStart(2, '0')}Z`,
    orderType: 'counter',
    customerPhone: null,
    billedBy: { membershipId: 'm-1', name: 'Priya Sharma' },
    tax: { gstScheme: 'regular', pricesIncludeTax: true, rounding: 'bill' },
    totals: {
      itemTotalPaise: 4900,
      taxablePaise: 4667,
      cgstPaise: 117,
      sgstPaise: 116,
      roundOffPaise: 0,
      totalPaise: 4900,
    },
    lines: [],
    payments: [],
  };
}

/** A fake Supabase client whose rpc answers from a script. */
function fakeDb(
  answer: (fn: string, args: unknown) => { error: { code: string; message: string } | null },
) {
  const rpc = vi.fn((fn: string, args: unknown) =>
    Promise.resolve({ data: null, ...answer(fn, args) }),
  );
  return { db: { rpc } as unknown as Db, rpc };
}

describe('Outbox.addBill', () => {
  it('numbers bills 1, 2, 3 for a device and year', async () => {
    const outbox = fresh();
    for (let i = 0; i < 3; i++) await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    const numbers = (await outbox.recent('device-1')).map((b) => b.payload.billSeq).sort();
    expect(numbers).toEqual([1, 2, 3]);
  });

  it('never gives two bills the same number, even when added at the same moment', async () => {
    const outbox = fresh();
    await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        outbox.addBill('device-1', '2627', (seq) =>
          payload(seq, `00000000-0000-7000-8000-0000000001${String(i).padStart(2, '0')}`),
        ),
      ),
    );
    const numbers = (await outbox.recent('device-1'))
      .map((b) => b.payload.billSeq)
      .sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it('starts a new series each financial year, and catches up with the server', async () => {
    const outbox = fresh();
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await outbox.catchUpCounter('device-1', '2627', 41);
    const next = await outbox.addBill('device-1', '2627', (seq) =>
      payload(seq, '00000000-0000-7000-8000-000000000999'),
    );
    expect(next.payload.billSeq).toBe(42);
    await outbox.catchUpCounter('device-1', '2627', 5); // never goes backwards
    const other = await outbox.addBill('device-1', '2728', (seq) => ({
      ...payload(seq, '00000000-0000-7000-8000-000000000888'),
      financialYear: '2728',
    }));
    expect(other.payload.billSeq).toBe(1);
  });
});

describe('syncOutbox', () => {
  it('sends queued bills oldest first and marks them synced', async () => {
    const outbox = fresh();
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    const { db, rpc } = fakeDb(() => ({ error: null }));
    expect(await syncOutbox(db, outbox, 'device-1', 'secret')).toEqual({
      sent: 2,
      failed: 0,
      offline: false,
    });
    expect(rpc.mock.calls.map((c) => (c[1] as { p: OrderPayload }).p.billSeq)).toEqual([1, 2]);
    expect(rpc.mock.calls[0]?.[1]).toMatchObject({ p_secret: 'secret' });
    expect(await outbox.pending('device-1')).toEqual({ queued: 0, failed: 0 });
  });

  it('stops at a network failure and keeps the rest queued', async () => {
    const outbox = fresh();
    for (let i = 0; i < 3; i++) await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    let calls = 0;
    const { db } = fakeDb(() =>
      ++calls === 2 ? { error: { code: '', message: 'Failed to fetch' } } : { error: null },
    );
    expect(await syncOutbox(db, outbox, 'device-1')).toEqual({ sent: 1, failed: 0, offline: true });
    expect(await outbox.pending('device-1')).toEqual({ queued: 2, failed: 0 });
  });

  it('keeps a bill the server refuses, marked for attention, and carries on', async () => {
    const outbox = fresh();
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    let calls = 0;
    const { db } = fakeDb(() =>
      ++calls === 1
        ? { error: { code: '22023', message: 'Bill lines don’t add up.' } }
        : { error: null },
    );
    expect(await syncOutbox(db, outbox, 'device-1')).toEqual({
      sent: 1,
      failed: 1,
      offline: false,
    });
    const failed = (await outbox.recent('device-1')).find((b) => b.status === 'failed');
    expect(failed?.error).toBe('Bill lines don’t add up.');
  });

  it('sends a void once the bill itself is on the server', async () => {
    const outbox = fresh();
    const bill = await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await outbox.requestVoid(bill.id, {
      reason: 'Customer cancelled',
      approvedBy: 'm-9',
      approvedByName: 'Rohan',
      at: '2026-11-10T06:05:00Z',
    });
    const { db, rpc } = fakeDb(() => ({ error: null }));
    await syncOutbox(db, outbox, 'device-1');
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(['upsert_order', 'void_order']);
    expect((await outbox.get(bill.id))?.void?.status).toBe('synced');
  });
});

describe('cash drawer', () => {
  const open = {
    id: 'shift-1',
    deviceId: 'device-1',
    businessDate: '2026-11-10',
    openedAt: '2026-11-10T03:00:00Z',
    openedBy: 'm-1',
    openedByName: 'Priya Sharma',
    openingCashPaise: 200_000,
  };
  const movement = (id: string, at: string) => ({
    id,
    shiftId: 'shift-1',
    kind: 'out' as const,
    amountPaise: 45_000,
    reason: 'Milk',
    by: 'm-1',
    byName: 'Priya Sharma',
    at,
  });

  it('keeps one open day per tablet, and closes it', async () => {
    const outbox = fresh();
    await outbox.startShift(open);
    await expect(outbox.startShift({ ...open, id: 'shift-2' })).rejects.toThrow();
    await outbox.addCashMovement('device-1', movement('cash-1', '2026-11-10T07:00:00Z'));
    expect((await outbox.openShift('device-1'))?.movements).toHaveLength(1);
    await outbox.endShift('device-1', {
      shiftId: 'shift-1',
      closedAt: '2026-11-10T16:00:00Z',
      closedBy: 'm-1',
      closedByName: 'Priya Sharma',
      countedCashPaise: 155_000,
      expectedCashPaise: 155_000,
      note: null,
    });
    expect(await outbox.openShift('device-1')).toBeUndefined();
    await expect(
      outbox.addCashMovement('device-1', movement('cash-2', '2026-11-10T17:00:00Z')),
    ).rejects.toThrow();
  });

  it('sends the open before its cash, and both before bills', async () => {
    const outbox = fresh();
    await outbox.startShift(open);
    await outbox.addCashMovement('device-1', movement('cash-1', '2026-11-10T07:00:00Z'));
    await outbox.addBill('device-1', '2627', (seq) => ({ ...payload(seq), shiftId: 'shift-1' }));
    const { db, rpc } = fakeDb(() => ({ error: null }));
    await syncOutbox(db, outbox, 'device-1', 'secret');
    expect(rpc.mock.calls.map((c) => [c[0], (c[1] as { p: { kind?: string } }).p.kind])).toEqual([
      ['record_shift', 'open'],
      ['record_shift', 'cash'],
      ['upsert_order', undefined],
    ]);
    expect(await outbox.pending('device-1')).toEqual({ queued: 0, failed: 0 });
  });

  it('holds back the rest of a day whose open the server refused', async () => {
    const outbox = fresh();
    await outbox.startShift(open);
    await outbox.addCashMovement('device-1', movement('cash-1', '2026-11-10T07:00:00Z'));
    const { db, rpc } = fakeDb((fn) =>
      fn === 'record_shift'
        ? { error: { code: '23505', message: 'This tablet already has an open day.' } }
        : { error: null },
    );
    await syncOutbox(db, outbox, 'device-1');
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(await outbox.pending('device-1')).toEqual({ queued: 1, failed: 1 });
  });

  it('picks up the server’s open day after storage was wiped, but not over its own', async () => {
    const outbox = fresh();
    expect(await outbox.adoptShift(open, [])).toBeDefined();
    expect(await outbox.adoptShift({ ...open, id: 'shift-9' }, [])).toBeUndefined();
    expect(await outbox.pending('device-1')).toEqual({ queued: 0, failed: 0 });
  });
});

describe('running orders and KOTs', () => {
  const header = (id: string, status: 'open' | 'billed' | 'cancelled' = 'open') => ({
    id,
    outletId: 'outlet-1',
    deviceId: 'device-1',
    orderType: 'dine_in' as const,
    table: '4',
    customerPhone: null,
    openedAt: '2026-12-07T06:00:00Z',
    openedBy: { membershipId: 'm-1', name: 'Priya Sharma' },
    status,
    rev: 1,
  });
  const kot = (orderId: string, seq: number) => ({
    id: `kot-${orderId}-${String(seq)}`,
    orderId,
    deviceId: 'device-1',
    deviceCode: 'T1',
    outletId: 'outlet-1',
    businessDate: '2026-12-07',
    seq,
    createdAt: '2026-12-07T06:00:00Z',
    createdBy: { membershipId: 'm-1', name: 'Priya Sharma' },
    items: [],
    version: 1,
    cancelled: false,
    changes: [],
    kitchenStatus: 'new' as const,
  });
  const cart = {
    lines: [],
    orderType: 'dine_in' as const,
    customerPhone: '',
    paymentMode: 'cash' as const,
    table: '4',
  };

  it('numbers KOTs per device per business day, never twice, and catches up with the server', async () => {
    const outbox = fresh();
    const send = (orderId: string, day = '2026-12-07') =>
      outbox.sendKot('device-1', day, (seq) => ({
        kot: kot(orderId, seq),
        order: {
          id: orderId,
          header: header(orderId),
          kots: [kot(orderId, seq)],
          cart,
          updatedAt: 'now',
        },
      }));
    const sent = await Promise.all([send('a'), send('b'), send('c')]);
    expect(sent.map((s) => s.kot.seq).sort()).toEqual([1, 2, 3]);
    expect((await send('d', '2026-12-08')).kot.seq).toBe(1);
    await outbox.catchUpKotCounter('device-1', '2026-12-07', 20);
    expect((await send('e')).kot.seq).toBe(21);
    expect((await outbox.openRunningOrders('device-1')).length).toBe(5);
  });

  it('sends running orders before bills, and keeps one changed on the way queued', async () => {
    const outbox = fresh();
    await outbox.saveRunningOrder('device-1', {
      id: 'o1',
      header: header('o1'),
      kots: [kot('o1', 1)],
      cart,
      updatedAt: 'now',
    });
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    const calls: string[] = [];
    const { db } = fakeDb((fn) => {
      calls.push(fn);
      return { error: null };
    });
    // A change lands while the first copy is being sent.
    const original = db.rpc.bind(db);
    (db as unknown as { rpc: unknown }).rpc = async (fn: string, args: unknown) => {
      if (fn === 'save_running_order' && calls.length === 0) {
        await outbox.saveRunningOrder('device-1', {
          id: 'o1',
          header: { ...header('o1'), rev: 2, table: '5' },
          kots: [kot('o1', 1)],
          cart,
          updatedAt: 'later',
        });
      }
      return original(fn as never, args as never);
    };
    await syncOutbox(db, outbox, 'device-1');
    expect(calls).toEqual(['save_running_order', 'upsert_order']);
    expect((await outbox.runningOrder('o1'))?.status).toBe('queued');
    await syncOutbox(db, outbox, 'device-1');
    expect((await outbox.runningOrder('o1'))?.status).toBe('synced');
    expect((await outbox.pending('device-1')).queued).toBe(0);
  });

  it('closes a billed or cancelled order here', async () => {
    const outbox = fresh();
    await outbox.saveRunningOrder('device-1', {
      id: 'o2',
      header: header('o2'),
      kots: [],
      cart,
      updatedAt: 'now',
    });
    await outbox.saveRunningOrder('device-1', {
      id: 'o2',
      header: header('o2', 'cancelled'),
      kots: [],
      cart,
      updatedAt: 'later',
    });
    expect(await outbox.openRunningOrders('device-1')).toEqual([]);
    expect((await outbox.runningOrder('o2'))?.localRev).toBe(2);
  });
});

describe('receipts', () => {
  const receipt = (id: string, kind: Receipt['kind'], orderId: string | null): Receipt => ({
    id,
    deviceId: 'device-1',
    shiftId: 'shift-9',
    businessDate: '2026-12-07',
    kind,
    customerPhone: '9826012345',
    orderId,
    mode: 'cash',
    amountPaise: 5_000,
    note: null,
    by: { membershipId: 'm-1', name: 'Priya Sharma' },
    at: '2026-12-07T06:00:00Z',
  });

  it('keeps them by drawer and by order, and sends them before bills', async () => {
    const outbox = fresh();
    await outbox.addBill('device-1', '2627', payload);
    await outbox.addReceipt(receipt('r1', 'advance', 'order-1'));
    await outbox.addReceipt(receipt('r2', 'due', null));
    expect(await outbox.shiftReceipts('shift-9')).toHaveLength(2);
    expect((await outbox.orderReceipts('order-1')).map((r) => r.id)).toEqual(['r1']);
    expect(await outbox.pending('device-1')).toEqual({ queued: 3, failed: 0 });

    const { db, rpc } = fakeDb(() => ({ error: null }));
    await syncOutbox(db, outbox, 'device-1', 'secret');
    expect(rpc.mock.calls.map((c) => c[0])).toEqual([
      'record_receipt',
      'record_receipt',
      'upsert_order',
    ]);
    expect(await outbox.pending('device-1')).toEqual({ queued: 0, failed: 0 });
  });

  it('keeps one the server refuses, marked for attention', async () => {
    const outbox = fresh();
    await outbox.addReceipt(receipt('r1', 'due', null));
    const { db } = fakeDb(() => ({ error: { code: '22023', message: 'Not this drawer' } }));
    await syncOutbox(db, outbox, 'device-1', 'secret');
    expect(await outbox.pending('device-1')).toEqual({ queued: 0, failed: 1 });
  });
});

describe('what the server refused', () => {
  const clash = {
    error: {
      code: '23505',
      message: 'duplicate key value violates unique constraint "orders_device_id_key"',
    },
  };
  const t3 = { id: 'device-3', code: 'T3' };
  const outlet = { id: 'outlet-1', code: 'ARC' };

  it('lists a bill whose number was taken, and gives it one from this device', async () => {
    const outbox = fresh();
    await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await syncOutbox(fakeDb(() => clash).db, outbox, 'device-1');

    const [problem] = await outbox.problems(await outbox.deviceIds());
    expect(problem).toMatchObject({
      kind: 'bill',
      ref: 'ARC-T1/2627/000001',
      amountPaise: 4900,
      numberTaken: true,
    });

    await outbox.catchUpCounter(t3.id, '2627', 7);
    const bill = await outbox.renumberBill(problem?.id ?? '', t3, outlet);
    expect(bill.payload).toMatchObject({
      deviceId: 'device-3',
      billSeq: 8,
      billNumber: 'ARC-T3/2627/000008',
    });

    const ok = fakeDb(() => ({ error: null }));
    expect(await syncOutbox(ok.db, outbox, 'device-3')).toMatchObject({ sent: 1, failed: 0 });
    expect(await outbox.problems(await outbox.deviceIds())).toEqual([]);
    // The next bill carries on after it.
    const next = await outbox.addBill('device-3', '2627', (seq) => payload(seq, 'next'));
    expect(next.payload.billSeq).toBe(9);
  });

  it('never renumbers a bill the server has, or one from another outlet', async () => {
    const outbox = fresh();
    const bill = await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    await expect(outbox.renumberBill(bill.id, t3, outlet)).rejects.toThrow('refused');
    await syncOutbox(fakeDb(() => clash).db, outbox, 'device-1');
    await expect(outbox.renumberBill(bill.id, t3, { id: 'outlet-2', code: 'MPN' })).rejects.toThrow(
      'another outlet',
    );
  });

  it('sends anything else again as it was', async () => {
    const outbox = fresh();
    const bill = await outbox.addBill('device-1', '2627', (seq) => payload(seq));
    const refused = { error: { code: '22023', message: "Payments don't add up to the bill." } };
    await syncOutbox(fakeDb(() => refused).db, outbox, 'device-1');
    const [problem] = await outbox.problems(['device-1']);
    expect(problem).toMatchObject({ numberTaken: false, error: refused.error.message });
    await outbox.retry({ kind: 'bill', id: bill.id });
    await syncOutbox(fakeDb(() => ({ error: null })).db, outbox, 'device-1');
    expect((await outbox.get(bill.id))?.status).toBe('synced');
  });
});
