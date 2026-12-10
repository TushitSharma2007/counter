import { describe, expect, it } from 'vitest';
import { EMPTY_CART, type Cart, type CartLine } from './cart.ts';
import { joinCarts, sameTable, tableNames } from './tables.ts';

const line = (key: string, qty: number, more: Partial<CartLine> = {}): CartLine => ({
  key,
  itemId: key,
  name: key,
  modifiers: [],
  unitPaise: 4900,
  taxRateBp: 500,
  qty,
  ...more,
});
const cart = (more: Partial<Cart>): Cart => ({ ...EMPTY_CART, orderType: 'dine_in', ...more });

describe('tableNames', () => {
  it('reads ranges, prefixes and single names', () => {
    expect(tableNames('1-4, G1-G3, Bar')).toEqual(['1', '2', '3', '4', 'G1', 'G2', 'G3', 'Bar']);
    expect(tableNames('G1-3')).toEqual(['G1', 'G2', 'G3']);
  });
  it('drops blanks and repeats, and takes odd ranges as they are', () => {
    expect(tableNames(' 1, 1 ,, bar, BAR')).toEqual(['1', 'bar']);
    expect(tableNames('5-2')).toEqual(['5-2']);
  });
  it('never makes more than a hundred', () => {
    expect(tableNames('1-9999')).toHaveLength(100);
  });
});

describe('sameTable', () => {
  it('ignores case and spaces, and an empty name is no table', () => {
    expect(sameTable('G1', ' g1 ')).toBe(true);
    expect(sameTable('', '')).toBe(false);
    expect(sameTable(null, '1')).toBe(false);
  });
});

describe('joinCarts', () => {
  it('adds up the same items and what the kitchen has', () => {
    const joined = joinCarts(
      cart({ table: '2', orderId: 'b', lines: [line('tea', 2)], sent: { tea: 2 } }),
      cart({
        table: '1',
        orderId: 'a',
        lines: [line('tea', 1), line('puff', 3)],
        sent: { tea: 1 },
      }),
    );
    expect(joined.table).toBe('2');
    expect(joined.orderId).toBe('b');
    expect(joined.lines.map((l) => [l.key, l.qty])).toEqual([
      ['tea', 3],
      ['puff', 3],
    ]);
    expect(joined.sent).toEqual({ tea: 3 });
  });
  it('keeps the customer of either, drops the other bill’s discount and any approval', () => {
    const joined = joinCarts(
      cart({ lines: [line('tea', 1)], discountApprovedBy: { membershipId: 'm', name: 'Rohan' } }),
      cart({
        lines: [line('puff', 1)],
        customerPhone: '9826012345',
        customerName: 'Asha',
        billDiscount: { discount: { kind: 'percent', bp: 1000 }, reason: 'Staff' },
      }),
    );
    expect(joined.customerPhone).toBe('9826012345');
    expect(joined.customerName).toBe('Asha');
    expect(joined.billDiscount).toBeUndefined();
    expect(joined.discountApprovedBy).toBeUndefined();
  });
});
