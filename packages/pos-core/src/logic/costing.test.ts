import { describe, expect, it } from 'vitest';
import {
  margin,
  planBatch,
  ownLines,
  percent,
  priceWithoutGst,
  recipeCost,
  recipeCostExact,
  usedLines,
} from './costing.ts';

const line = (
  materialId: string,
  qty: number,
  at: { itemId?: string; variantId?: string; modifierId?: string },
) => ({
  materialId,
  qty,
  itemId: at.itemId ?? null,
  variantId: at.variantId ?? null,
  modifierId: at.modifierId ?? null,
});

const lines = [
  line('beans', 18, { itemId: 'latte' }),
  line('milk', 200, { itemId: 'latte' }),
  line('beans', 18, { itemId: 'latte', variantId: 'large' }),
  line('milk', 300, { itemId: 'latte', variantId: 'large' }),
  line('beans', 9, { modifierId: 'extra-shot' }),
];
// ₹1,200 a kilo of beans, ₹60 a litre of milk.
const costs = new Map([
  ['beans', 120],
  ['milk', 6],
]);

describe('recipes', () => {
  it('uses a size’s own recipe, or the item’s when it has none', () => {
    expect(usedLines(lines, { itemId: 'latte', variantId: 'large' }).lines).toHaveLength(2);
    expect(usedLines(lines, { itemId: 'latte', variantId: 'large' }).inherited).toBe(false);
    const regular = usedLines(lines, { itemId: 'latte', variantId: 'regular' });
    expect(regular.inherited).toBe(true);
    expect(regular.lines.map((l) => l.qty)).toEqual([18, 200]);
    expect(ownLines(lines, { modifierId: 'extra-shot' })).toHaveLength(1);
    expect(usedLines(lines, { itemId: 'chai', variantId: null }).lines).toEqual([]);
  });

  it('costs a recipe from material prices', () => {
    // 18 g × ₹1.20 + 200 ml × ₹0.06 = ₹21.60 + ₹12 = ₹33.60
    expect(recipeCost(usedLines(lines, { itemId: 'latte', variantId: null }).lines, costs)).toBe(
      3_360,
    );
    expect(recipeCostExact([{ materialId: 'beans', qty: 0.5 }], costs)).toBe(60);
    expect(recipeCost([{ materialId: 'unknown', qty: 10 }], costs)).toBe(0);
  });
});

describe('what a drink earns', () => {
  const regular = { gstScheme: 'regular' as const, pricesIncludeTax: true };

  it('takes GST out of prices that include it', () => {
    expect(priceWithoutGst(14_900, 500, regular)).toBe(14_190);
    expect(priceWithoutGst(14_900, 500, { ...regular, pricesIncludeTax: false })).toBe(14_900);
    expect(priceWithoutGst(14_900, 500, { gstScheme: 'composition', pricesIncludeTax: true })).toBe(
      14_900,
    );
    expect(priceWithoutGst(14_900, 0, regular)).toBe(14_900);
    expect(
      priceWithoutGst(14_900, 500, { gstScheme: 'unregistered', pricesIncludeTax: true }),
    ).toBe(14_900);
  });

  it('works out profit and food cost, and flags a costly one', () => {
    expect(margin(14_190, 3_360)).toEqual({
      profitPaise: 10_830,
      foodCost: 3_360 / 14_190,
      tooHigh: false,
    });
    expect(percent(3_360 / 14_190)).toBe('24%');
    expect(margin(10_000, 4_000).tooHigh).toBe(true);
    expect(margin(0, 500)).toEqual({ profitPaise: -500, foodCost: null, tooHigh: true });
    expect(margin(0, 0).tooHigh).toBe(false);
  });
});

describe('planBatch', () => {
  const costs = new Map([
    ['beans', 120],
    ['sugar', 4.5],
  ]);
  const coldBrew = [
    { materialId: 'beans', qty: 200 },
    { materialId: 'sugar', qty: 30 },
  ];

  it('scales the batch recipe to what was made and costs it', () => {
    const plan = planBatch(coldBrew, 2000, 1000, costs);
    expect(plan.uses).toEqual([
      { materialId: 'beans', qty: 100 },
      { materialId: 'sugar', qty: 15 },
    ]);
    expect(plan.costPaise).toBe(12_068); // 100 g × ₹1.20 + 15 g × ₹0.045 = ₹120.68 (rounded)
    expect(plan.unitCostPaise).toBeCloseTo(12.0675, 6);
  });

  it('rounds inputs as the database stores them', () => {
    expect(planBatch([{ materialId: 'beans', qty: 200 }], 3000, 1000, costs).uses).toEqual([
      { materialId: 'beans', qty: 66.667 },
    ]);
  });

  it('makes nothing from nothing', () => {
    expect(planBatch(coldBrew, 2000, 0, costs)).toEqual({
      uses: [],
      costPaise: 0,
      unitCostPaise: 0,
    });
    expect(planBatch(coldBrew, 0, 500, costs).uses).toEqual([]);
  });
});
