import { describe, expect, it } from 'vitest';
import { DEFAULT_TAX } from './bill.ts';
import { cartTotals, EMPTY_CART, type Cart, type CartLine } from './cart.ts';
import { leftToSplit, splitCart } from './split.ts';

const line = (key: string, unitPaise: number, qty: number, more: Partial<CartLine> = {}) => ({
  key,
  itemId: key,
  name: key,
  modifiers: [],
  unitPaise,
  taxRateBp: 500,
  qty,
  ...more,
});
const cart = (more: Partial<Cart>): Cart => ({
  ...EMPTY_CART,
  orderType: 'dine_in',
  table: '4',
  ...more,
});
const total = (c: Cart) => cartTotals(c, DEFAULT_TAX);

describe('splitCart', () => {
  const tea = line('tea', 4_900, 2);
  const puff = line('puff', 3_900, 3);

  it('gives each person their items, and only the first keeps the order and the customer', () => {
    const parts = splitCart(
      cart({
        lines: [tea, puff],
        orderId: 'o1',
        sent: { tea: 2, puff: 3 },
        customerPhone: '9826012345',
        customerName: 'Asha',
      }),
      { tea: [1, 1], puff: [0, 3] },
      2,
    );
    expect(parts.map((p) => p.lines.map((l) => [l.key, l.qty]))).toEqual([
      [['tea', 1]],
      [
        ['tea', 1],
        ['puff', 3],
      ],
    ]);
    expect(parts[0]).toMatchObject({ orderId: 'o1', customerPhone: '9826012345', table: '4' });
    expect(parts[1]).toMatchObject({ customerPhone: '', table: '4' });
    expect(parts[1]?.orderId).toBeUndefined();
    expect(parts.map((p) => total(p).totalPaise)).toEqual([4_900, 16_600]);
  });

  it('shares rupee discounts exactly, and keeps percentages', () => {
    const whole = cart({
      lines: [{ ...tea, discount: { kind: 'amount', paise: 101 } }, puff],
      billDiscount: { reason: 'Offer', discount: { kind: 'amount', paise: 5_000 } },
    });
    const parts = splitCart(whole, { tea: [1, 1], puff: [1, 2] }, 2);
    const off = parts.reduce((sum, p) => sum + total(p).discountPaise, 0);
    expect(off).toBe(total(whole).discountPaise);

    const percent = splitCart(
      cart({
        lines: [tea],
        billDiscount: { reason: 'Staff', discount: { kind: 'percent', bp: 1_000 } },
      }),
      { tea: [1, 1] },
      2,
    );
    expect(percent.map((p) => total(p).discountPaise)).toEqual([490, 490]);
  });

  it('refuses items on nobody’s bill, and a person with nothing', () => {
    const c = cart({ lines: [tea, puff] });
    expect(leftToSplit(c, { tea: [1, 0] })).toEqual({ tea: 1, puff: 3 });
    expect(() => splitCart(c, { tea: [1, 0] }, 2)).toThrow('Every item');
    expect(() => splitCart(c, { tea: [2, 0], puff: [3, 0] }, 2)).toThrow('Everyone');
  });
});
