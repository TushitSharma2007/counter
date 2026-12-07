import { describe, expect, it } from 'vitest';
import { advanceHeld, applyAdvance, makeReceipt, mergeReceipts } from './receipt.ts';
import { summariseShift } from './shift.ts';
import { buildOrder } from './order.ts';
import { EMPTY_CART } from './cart.ts';
import { computeBill } from './bill.ts';

const by = { membershipId: 'm1', name: 'Priya Sharma' };
const now = '2026-12-07T06:00:00.000Z';

describe('makeReceipt', () => {
  it('makes a due paid back, dated to the business day', () => {
    const r = makeReceipt({
      kind: 'due',
      deviceId: 'd1',
      shiftId: 's1',
      customerPhone: '9826012345',
      mode: 'cash',
      amountPaise: 9_900,
      note: '  part payment ',
      by,
      now,
      newId: () => 'r1',
    });
    expect(r).toMatchObject({
      id: 'r1',
      kind: 'due',
      orderId: null,
      businessDate: '2026-12-07',
      note: 'part payment',
      shiftId: 's1',
    });
  });

  it('needs a real phone, a sensible amount, and an order for an advance', () => {
    const base = { deviceId: 'd1', mode: 'cash' as const, by, now };
    expect(() =>
      makeReceipt({ ...base, kind: 'due', customerPhone: '12345', amountPaise: 100 }),
    ).toThrow(/phone/);
    expect(() =>
      makeReceipt({ ...base, kind: 'due', customerPhone: '9826012345', amountPaise: 0 }),
    ).toThrow(RangeError);
    expect(() =>
      makeReceipt({ ...base, kind: 'due', customerPhone: '9826012345', amountPaise: 10.5 }),
    ).toThrow(RangeError);
    expect(() =>
      makeReceipt({ ...base, kind: 'advance', customerPhone: '9826012345', amountPaise: 100 }),
    ).toThrow(/order/);
  });
});

describe('advances', () => {
  it('holds what was taken less what was given back', () => {
    expect(
      advanceHeld([
        { kind: 'advance', amountPaise: 50_000 },
        { kind: 'advance', amountPaise: 20_000 },
        { kind: 'refund', amountPaise: 5_000 },
      ]),
    ).toBe(65_000);
  });

  it('pays the bill as far as it goes', () => {
    expect(applyAdvance(80_000, 50_000)).toEqual({
      usePaise: 50_000,
      leftToPayPaise: 30_000,
      giveBackPaise: 0,
    });
  });

  it('gives back what the bill did not use', () => {
    expect(applyAdvance(40_000, 50_000)).toEqual({
      usePaise: 40_000,
      leftToPayPaise: 0,
      giveBackPaise: 10_000,
    });
    expect(applyAdvance(40_000, 0).usePaise).toBe(0);
  });

  it('counts a receipt known here and on the server once', () => {
    expect(mergeReceipts([{ id: 'a' }, { id: 'b' }], [{ id: 'b' }, { id: 'c' }])).toHaveLength(3);
  });
});

describe('dues on bills', () => {
  const tax = { gstScheme: 'regular', pricesIncludeTax: true, rounding: 'bill' } as const;
  const cart = {
    ...EMPTY_CART,
    lines: [
      {
        key: 'k',
        itemId: 'i1',
        name: 'Cold Coffee',
        unitPaise: 14_900,
        qty: 1,
        taxRateBp: 500,
        modifiers: [],
      },
    ],
  };
  const totals = computeBill(cart.lines, tax);
  const input = {
    totals,
    tax,
    device: { id: 'd1', code: 'T1' },
    outlet: { id: 'o1', code: 'ARC' },
    billedBy: by,
    seq: 1,
    now,
  };

  it('needs the customer’s phone', () => {
    expect(() =>
      buildOrder({ ...input, cart, payments: [{ mode: 'due', amountPaise: totals.totalPaise }] }),
    ).toThrow(/phone/);
  });

  it('keeps the name with the number, and what the bill replaces', () => {
    const order = buildOrder({
      ...input,
      cart: {
        ...cart,
        customerPhone: '9826012345',
        customerName: ' Ravi Verma ',
        replacesOrderId: 'old',
      },
      payments: [{ mode: 'due', amountPaise: totals.totalPaise }],
    });
    expect(order.customerName).toBe('Ravi Verma');
    expect(order.replacesOrderId).toBe('old');
    expect(order.payments[0]?.mode).toBe('due');
  });
});

describe('the drawer with dues and advances', () => {
  it('counts cash receipts and leaves dues and advances out of card sales', () => {
    const s = summariseShift(
      { openingCashPaise: 100_000 },
      [],
      [
        {
          voided: false,
          totalPaise: 14_900,
          payments: [
            { id: 'p1', mode: 'advance', amountPaise: 5_000, tenderedPaise: null },
            { id: 'p2', mode: 'due', amountPaise: 9_900, tenderedPaise: null },
          ],
        },
      ],
      [
        { kind: 'advance', mode: 'cash', amountPaise: 5_000 },
        { kind: 'due', mode: 'upi', amountPaise: 4_000 },
        { kind: 'refund', mode: 'cash', amountPaise: 1_000 },
      ],
    );
    expect(s).toMatchObject({
      cardSalesPaise: 0,
      dueSalesPaise: 9_900,
      advanceUsedPaise: 5_000,
      advancesReceivedPaise: 5_000,
      duesReceivedPaise: 4_000,
      refundsPaise: 1_000,
      receiptsCashPaise: 4_000,
      expectedCashPaise: 104_000,
    });
  });
});

describe('cartFromBill', () => {
  it('brings a paid bill back to bill again, saying what it replaces', async () => {
    const { cartFromBill } = await import('./order.ts');
    const billTotals = computeBill([{ unitPaise: 23_900, qty: 2, taxRateBp: 500 }], {
      gstScheme: 'regular',
      pricesIncludeTax: true,
      rounding: 'bill',
    });
    const order = buildOrder({
      cart: {
        ...EMPTY_CART,
        orderType: 'dine_in',
        table: '4',
        customerPhone: '9826012345',
        customerName: 'Ravi Verma',
        lines: [
          {
            key: 'k1',
            itemId: 'latte',
            name: 'Hazelnut Latte',
            variant: { id: 'v-l', name: 'Large' },
            modifiers: [{ id: 'oat', name: 'Oat milk', pricePaise: 4_000 }],
            unitPaise: 23_900,
            taxRateBp: 500,
            qty: 2,
            note: 'Less sugar',
            discount: { kind: 'amount', paise: 2_000 },
          },
        ],
      },
      totals: billTotals,
      tax: { gstScheme: 'regular', pricesIncludeTax: true, rounding: 'bill' },
      payments: [{ mode: 'cash', amountPaise: billTotals.totalPaise }],
      device: { id: 'd1', code: 'T1' },
      outlet: { id: 'o1', code: 'ARC' },
      billedBy: by,
      seq: 7,
      now,
    });
    const cart = cartFromBill(order);
    expect(cart).toMatchObject({
      orderType: 'dine_in',
      table: '4',
      customerPhone: '9826012345',
      customerName: 'Ravi Verma',
      replacesOrderId: order.id,
    });
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({
      name: 'Hazelnut Latte',
      qty: 2,
      variant: { name: 'Large' },
      note: 'Less sugar',
      discount: { kind: 'amount', paise: 2_000 },
    });
  });
});
