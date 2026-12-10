import { describe, expect, it } from 'vitest';
import { toOrder, type StockNeed } from './reorder.ts';

const need = (over: Partial<StockNeed>): StockNeed => ({
  unit: 'g',
  qty: 0,
  lowStockAt: 0,
  dailyUse: 0,
  onOrder: 0,
  ...over,
});

describe('toOrder', () => {
  it('covers the days on top of the warning level, less what is here', () => {
    expect(toOrder(need({ qty: 2000, lowStockAt: 1000, dailyUse: 500 }), 7)).toBe(2500);
  });
  it('counts what is already on its way', () => {
    expect(toOrder(need({ qty: 2000, lowStockAt: 1000, dailyUse: 500, onOrder: 2500 }), 7)).toBe(0);
  });
  it('orders nothing when there is enough, or nothing is known', () => {
    expect(toOrder(need({ qty: 9000, dailyUse: 500 }), 7)).toBe(0);
    expect(toOrder(need({}), 7)).toBe(0);
  });
  it('treats stock below zero as none', () => {
    expect(toOrder(need({ qty: -800, lowStockAt: 1000 }), 3)).toBe(1000);
  });
  it('rounds up to something a vendor can weigh or count', () => {
    expect(toOrder(need({ dailyUse: 43 }), 7)).toBe(400);
    expect(toOrder(need({ unit: 'pc', dailyUse: 2.3 }), 7)).toBe(17);
    expect(toOrder(need({ dailyUse: 0.1 * 3 * 1000 }), 1)).toBe(300);
  });
});
