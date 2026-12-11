import { describe, expect, it } from 'vitest';
import { DEFAULT_TAX } from './bill.ts';
import { cartReducer, cartTotals, EMPTY_CART, type Cart } from './cart.ts';
import { channelLabel, markedUp, platformPrice, priceKey, type PlatformPrices } from './channel.ts';
import { resumeCart, type RunningOrderHeader } from './kot.ts';
import { buildOrder, cartFromBill, draftBill } from './order.ts';
import { summariseShift } from './shift.ts';

const zomato: PlatformPrices = {
  platform: 'zomato',
  markupBp: 2_000,
  prices: { [priceKey('latte', 'L')]: 26_000 },
};

describe('platform prices', () => {
  it('adds the markup and lands on a whole rupee', () => {
    expect(markedUp(14_900, 2_000)).toBe(17_900); // 178.80
    expect(markedUp(14_900, 0)).toBe(14_900);
    expect(markedUp(10_000, -1_000)).toBe(9_000);
  });

  it('uses the item’s own price there when it has one', () => {
    expect(platformPrice(zomato, 19_900, 'latte', 'L')).toBe(26_000);
    expect(platformPrice(zomato, 19_900, 'latte', 'S')).toBe(23_900);
    expect(platformPrice(zomato, 19_900, 'latte')).toBe(23_900);
  });
});

const line = {
  itemId: 'cc',
  name: 'Cold Coffee',
  modifiers: [],
  unitPaise: 14_900,
  taxRateBp: 500,
};
let cart: Cart = cartReducer(
  { ...EMPTY_CART, customerPhone: '9826012345', customerName: 'Asha' },
  { type: 'add', line, qty: 2 },
);
cart = cartReducer(cart, {
  type: 'channel',
  channel: 'zomato',
  lines: cart.lines.map((l) => ({ ...l, unitPaise: 17_900 })),
});
cart = cartReducer(cart, { type: 'channelOrderId', value: ' 48 21#' });

const input = {
  cart,
  totals: cartTotals(cart, DEFAULT_TAX),
  tax: DEFAULT_TAX,
  device: { id: 'd', code: 'T1' },
  outlet: { id: 'o', code: 'ARC' },
  billedBy: { membershipId: null, name: 'Priya' },
  seq: 1,
  now: '2026-12-11T10:00:00Z',
};

describe('a platform order', () => {
  it('is a delivery at their prices, with no customer number and no GST', () => {
    expect(cart).toMatchObject({
      orderType: 'delivery',
      customerPhone: '',
      channel: 'zomato',
      channelOrderId: '4821',
    });
    expect(cart.customerName).toBeUndefined();
    expect(cartTotals(cart, DEFAULT_TAX)).toMatchObject({
      totalPaise: 35_800,
      taxablePaise: 35_800,
      cgstPaise: 0,
      sgstPaise: 0,
    });
    // Prices that don't include tax make no difference: none is added.
    expect(cartTotals(cart, { ...DEFAULT_TAX, pricesIncludeTax: false }).totalPaise).toBe(35_800);
  });

  it('is billed as paid online, and only so', () => {
    const bill = buildOrder({ ...input, payments: [{ mode: 'online', amountPaise: 35_800 }] });
    expect(bill).toMatchObject({
      channel: 'zomato',
      channelOrderId: '4821',
      tax: { gstScheme: 'platform' },
      payments: [{ mode: 'online', amountPaise: 35_800 }],
    });
    expect(cartFromBill(bill)).toMatchObject({ channel: 'zomato', channelOrderId: '4821' });
    expect(() =>
      buildOrder({ ...input, payments: [{ mode: 'cash', amountPaise: 35_800 }] }),
    ).toThrow(RangeError);
    const own = cartReducer(cart, { type: 'channel', channel: null, lines: cart.lines });
    expect(() =>
      buildOrder({
        ...input,
        cart: own,
        totals: cartTotals(own, DEFAULT_TAX),
        payments: [{ mode: 'online', amountPaise: 35_800 }],
      }),
    ).toThrow(RangeError);
    expect(draftBill(input)).toMatchObject({ channel: 'zomato', payments: [] });
  });

  it('goes back to an ordinary bill, and the next bill starts at the counter', () => {
    const own = cartReducer(cart, { type: 'channel', channel: null, lines: cart.lines });
    expect(own.channel).toBeUndefined();
    expect(own.channelOrderId).toBeUndefined();
    expect(cartReducer(cart, { type: 'reset' })).toEqual(EMPTY_CART);
  });

  it('keeps its platform and ID when another counter picks it up', () => {
    const header: RunningOrderHeader = {
      id: 'r',
      outletId: 'o',
      deviceId: 'd',
      orderType: 'delivery',
      table: null,
      customerPhone: null,
      openedAt: input.now,
      openedBy: input.billedBy,
      status: 'open',
      rev: 1,
      channel: 'swiggy',
      channelOrderId: '99',
    };
    expect(resumeCart(header, [])).toMatchObject({ channel: 'swiggy', channelOrderId: '99' });
    expect(channelLabel(header)).toBe('Swiggy 99');
    expect(channelLabel({ channel: 'swiggy' })).toBe('Swiggy');
    expect(channelLabel({})).toBeNull();
  });

  it('is in the day’s sales but in nobody’s drawer', () => {
    const s = summariseShift(
      { openingCashPaise: 100_000 },
      [],
      [
        {
          payments: [{ id: 'p', mode: 'online', amountPaise: 35_800, tenderedPaise: null }],
          totalPaise: 35_800,
          voided: false,
        },
      ],
    );
    expect(s).toMatchObject({
      salesPaise: 35_800,
      onlineSalesPaise: 35_800,
      expectedCashPaise: 100_000,
      expectedUpiPaise: 0,
      expectedCardPaise: 0,
    });
  });
});
