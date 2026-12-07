import { describe, expect, it } from 'vitest';
import { cartReducer, EMPTY_CART, hasSent, type Cart, type CartLine } from './cart.ts';
import {
  buildKot,
  cancelKot,
  cartFromKots,
  kotNeedsApproval,
  mergeKots,
  minutesSince,
  nextKitchenStatus,
  resumeCart,
  sentQuantities,
  takeOffKots,
  unsentItems,
  type Kot,
  type RunningOrderHeader,
} from './kot.ts';
import { buildOrder } from './order.ts';
import { DEFAULT_TAX } from './bill.ts';
import { cartTotals } from './cart.ts';

const latte: Omit<CartLine, 'key' | 'qty'> = {
  itemId: 'latte',
  name: 'Café Latte',
  variant: { id: 'l', name: 'Large' },
  modifiers: [{ id: 'oat', name: 'Oat milk', pricePaise: 3000 }],
  unitPaise: 21900,
  taxRateBp: 500,
};
const puff: Omit<CartLine, 'key' | 'qty'> = {
  itemId: 'puff',
  name: 'Veg Puff',
  modifiers: [],
  unitPaise: 3900,
  taxRateBp: 500,
};

const by = { membershipId: 'm1', name: 'Anita' };
let ids = 0;
const newId = () => `id-${String((ids += 1))}`;

function kotFor(cart: Cart, seq: number, now: string): Kot {
  return buildKot({
    cart,
    orderId: cart.orderId ?? 'order-1',
    device: { id: 'dev', code: 'T1' },
    outletId: 'out',
    by,
    seq,
    now,
    newId,
  });
}

function send(cart: Cart, kot: Kot): Cart {
  return cartReducer(cart, {
    type: 'sent',
    orderId: kot.orderId,
    items: kot.items.map((i) => ({ key: i.key, qty: i.qty })),
  });
}

describe('KOTs from the bill', () => {
  it('sends everything the first time, then only what was added', () => {
    let cart = cartReducer(EMPTY_CART, { type: 'add', line: latte, qty: 2 });
    cart = cartReducer(cart, { type: 'add', line: puff });
    cart = cartReducer(cart, { type: 'lineNote', key: cart.lines[0]?.key ?? '', note: 'less ice' });
    const first = kotFor(cart, 1, '2026-12-07T06:00:00Z');
    expect(first.items.map((i) => [i.name, i.qty, i.note])).toEqual([
      ['Café Latte', 2, 'less ice'],
      ['Veg Puff', 1, undefined],
    ]);
    expect(first.businessDate).toBe('2026-12-07');
    cart = send(cart, first);
    expect(unsentItems(cart)).toEqual([]);
    expect(() => kotFor(cart, 2, '2026-12-07T06:05:00Z')).toThrow(/Nothing new/);

    cart = cartReducer(cart, { type: 'add', line: puff, qty: 2 });
    const second = kotFor(cart, 2, '2026-12-07T06:05:00Z');
    expect(second.items).toEqual([expect.objectContaining({ name: 'Veg Puff', qty: 2 })]);
    cart = send(cart, second);
    expect(cart.sent).toEqual(sentQuantities([first, second]));
    expect(cart.orderId).toBe('order-1');
  });

  it('never takes sent items off the bill by tapping minus, remove or clear', () => {
    let cart = cartReducer(EMPTY_CART, { type: 'add', line: puff, qty: 2 });
    cart = send(cart, kotFor(cart, 1, '2026-12-07T06:00:00Z'));
    cart = cartReducer(cart, { type: 'increment', key: cart.lines[0]?.key ?? '' });
    const key = cart.lines[0]?.key ?? '';
    expect(cartReducer(cart, { type: 'decrement', key }).lines[0]?.qty).toBe(2);
    expect(
      cartReducer(cartReducer(cart, { type: 'decrement', key }), { type: 'decrement', key }),
    ).toEqual(cartReducer(cart, { type: 'decrement', key }));
    expect(cartReducer(cart, { type: 'remove', key }).lines[0]?.qty).toBe(2);
    expect(cartReducer(cart, { type: 'clear' })).toBe(cart);
    expect(hasSent(cart)).toBe(true);
    expect(cartReducer(cart, { type: 'reset' }).lines).toEqual([]);
    expect(hasSent(cartReducer(cart, { type: 'reset' }))).toBe(false);
  });

  it('takes items off the newest ticket first, and cancels a ticket left empty', () => {
    let cart = cartReducer(EMPTY_CART, { type: 'add', line: puff, qty: 2 });
    const first = kotFor(cart, 1, '2026-12-07T06:00:00Z');
    cart = send(cart, first);
    cart = cartReducer(cart, { type: 'add', line: puff, qty: 1 });
    const second = kotFor(cart, 2, '2026-12-07T06:10:00Z');
    cart = send(cart, second);
    const key = second.items[0]?.key ?? '';

    const changed = takeOffKots([first, second], {
      key,
      qty: 2,
      reason: 'Customer changed mind',
      by,
      at: '2026-12-07T06:12:00Z',
    });
    expect(changed.map((k) => [k.seq, k.version, k.cancelled, k.items[0]?.qty])).toEqual([
      [2, 2, true, 1], // emptied: cancelled, its line kept for the record
      [1, 2, false, 1],
    ]);
    expect(changed[0]?.changes[0]?.removed).toEqual([{ key, name: 'Veg Puff', qty: 1 }]);
    expect(sentQuantities(changed)).toEqual({ [key]: 1 });
    expect(() =>
      takeOffKots([first, second], { key, qty: 4, reason: 'too many', by, at: 'x' }),
    ).toThrow(/don’t have that many/);
    expect(() => takeOffKots([first], { key, qty: 1, reason: ' ', by, at: 'x' })).toThrow(/why/);

    const after = cartReducer(cart, { type: 'unsend', key, qty: 2 });
    expect(after.lines[0]?.qty).toBe(1);
    expect(after.sent?.[key]).toBe(1);
  });

  it('cancels a whole ticket once, with what it held', () => {
    const cart = cartReducer(EMPTY_CART, { type: 'add', line: latte });
    const kot = kotFor(cart, 1, '2026-12-07T06:00:00Z');
    const cancelled = cancelKot(kot, { at: 'later', by, reason: 'Order cancelled' });
    expect(cancelled).toMatchObject({ cancelled: true, version: 2 });
    expect(cancelled.changes[0]?.removed).toEqual([
      { key: kot.items[0]?.key, name: 'Café Latte', qty: 1 },
    ]);
    expect(cancelKot(cancelled, { at: 'x', by, reason: 'again' })).toBe(cancelled);
    expect(sentQuantities([cancelled])).toEqual({});
  });

  it('asks a manager only once the kitchen has made it', () => {
    const kot = kotFor(
      cartReducer(EMPTY_CART, { type: 'add', line: puff }),
      1,
      '2026-12-07T06:00:00Z',
    );
    expect(kotNeedsApproval(kot)).toBe(false);
    expect(kotNeedsApproval({ ...kot, kitchenStatus: 'preparing' })).toBe(false);
    expect(kotNeedsApproval({ ...kot, kitchenStatus: 'ready' })).toBe(true);
    expect(kotNeedsApproval({ ...kot, kitchenStatus: 'served' })).toBe(true);
  });

  it('rebuilds another counter’s running order from its tickets, and bills it under its id', () => {
    let cart = cartReducer(EMPTY_CART, { type: 'orderType', value: 'dine_in' });
    cart = cartReducer(cart, { type: 'add', line: latte });
    const one = kotFor({ ...cart, orderId: 'run-9' }, 1, '2026-12-07T06:00:00Z');
    cart = cartReducer(cart, { type: 'add', line: latte });
    cart = cartReducer(cart, { type: 'add', line: puff });
    cart = send(cart, one);
    const two = kotFor({ ...cart, orderId: 'run-9' }, 2, '2026-12-07T06:03:00Z');
    const gone = cancelKot(kotFor({ ...cart, orderId: 'run-9' }, 3, '2026-12-07T06:04:00Z'), {
      at: 'x',
      by,
      reason: 'duplicate',
    });
    const header: RunningOrderHeader = {
      id: 'run-9',
      outletId: 'out',
      deviceId: 'dev',
      orderType: 'dine_in',
      table: '4',
      customerPhone: null,
      openedAt: '2026-12-07T06:00:00Z',
      openedBy: by,
      status: 'open',
      rev: 1,
    };
    const rebuilt = cartFromKots(header, [two, gone, one]);
    expect(rebuilt.lines.map((l) => [l.name, l.qty])).toEqual([
      ['Café Latte', 2],
      ['Veg Puff', 1],
    ]);
    expect(rebuilt).toMatchObject({ orderId: 'run-9', table: '4', orderType: 'dine_in' });
    expect(unsentItems(rebuilt)).toEqual([]);

    const totals = cartTotals(rebuilt, DEFAULT_TAX);
    const bill = buildOrder({
      cart: rebuilt,
      totals,
      tax: DEFAULT_TAX,
      payments: [{ mode: 'cash', amountPaise: totals.totalPaise }],
      device: { id: 'dev2', code: 'T2' },
      outlet: { id: 'out', code: 'ARC' },
      billedBy: by,
      seq: 7,
      now: '2026-12-07T07:00:00Z',
      newId,
    });
    expect(bill.id).toBe('run-9');
  });

  it('walks a ticket through the kitchen', () => {
    expect(nextKitchenStatus('new', 'counter')).toEqual({
      status: 'preparing',
      label: 'Start preparing',
    });
    expect(nextKitchenStatus('preparing', 'counter')?.status).toBe('ready');
    expect(nextKitchenStatus('ready', 'dine_in')?.label).toBe('Served');
    expect(nextKitchenStatus('ready', 'takeaway')?.label).toBe('Handed over');
    expect(nextKitchenStatus('served', 'counter')).toBeNull();
    expect(minutesSince('2026-12-07T06:00:00Z', Date.parse('2026-12-07T06:07:59Z'))).toBe(7);
    expect(minutesSince('2026-12-07T06:00:00Z', Date.parse('2026-12-07T05:00:00Z'))).toBe(0);
  });
});

describe('one order on several counters', () => {
  const header: RunningOrderHeader = {
    id: 'run-1',
    outletId: 'out',
    deviceId: 'dev',
    orderType: 'dine_in',
    table: '2',
    customerPhone: null,
    openedAt: '2026-12-07T06:00:00Z',
    openedBy: by,
    status: 'open',
    rev: 1,
  };

  it('keeps the newest counter version and the kitchen’s progress', () => {
    let cart = cartReducer(EMPTY_CART, { type: 'add', line: puff, qty: 2 });
    cart = { ...cart, orderId: 'run-1' };
    const mine = kotFor(cart, 1, '2026-12-07T06:00:00Z');
    const edited = { ...mine, version: 2, items: [{ ...mine.items[0], qty: 1 }] } as Kot;
    const theirs = { ...kotFor(cart, 1, '2026-12-07T06:05:00Z'), deviceId: 'dev2' };
    const merged = mergeKots([mine], [{ ...edited, kitchenStatus: 'preparing' }, theirs]);
    expect(merged.map((k) => [k.id, k.version, k.kitchenStatus])).toEqual([
      [mine.id, 2, 'preparing'],
      [theirs.id, 1, 'new'],
    ]);
    const stale = mergeKots([edited], [{ ...mine, kitchenStatus: 'ready' }]);
    expect(stale[0]).toMatchObject({ version: 2, kitchenStatus: 'ready' });
  });

  it('puts back unsent items, notes and discounts on top of the tickets', () => {
    let draft = cartReducer(EMPTY_CART, { type: 'add', line: puff, qty: 2 });
    draft = { ...draft, orderId: 'run-1' };
    const kot = kotFor(draft, 1, '2026-12-07T06:00:00Z');
    draft = send(draft, kot);
    draft = cartReducer(draft, { type: 'add', line: puff });
    draft = cartReducer(draft, { type: 'add', line: latte });
    const key = draft.lines[0]?.key ?? '';
    draft = cartReducer(draft, {
      type: 'lineDiscount',
      key,
      discount: { kind: 'percent', bp: 1000 },
    });
    const other = { ...kotFor({ ...draft, sent: {} }, 9, '2026-12-07T06:02:00Z') };
    // Another counter sent one more puff meanwhile.
    const theirs = {
      ...other,
      items: other.items.filter((i) => i.key === key).map((i) => ({ ...i, qty: 1 })),
    };
    const resumed = resumeCart(header, [kot, theirs], draft);
    expect(resumed.lines.map((l) => [l.name, l.qty])).toEqual([
      ['Veg Puff', 4],
      ['Café Latte', 1],
    ]);
    expect(resumed.sent).toEqual({ [key]: 3 });
    expect(resumed.lines[0]?.discount).toEqual({ kind: 'percent', bp: 1000 });
    expect(unsentItems(resumed).map((i) => [i.name, i.qty])).toEqual([
      ['Veg Puff', 1],
      ['Café Latte', 1],
    ]);
    expect(resumeCart(header, [kot])).toEqual(cartFromKots(header, [kot]));
  });
});
