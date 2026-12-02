import { describe, expect, it } from 'vitest';
import { costLabel, formatQty, fromBig, recipeCost, toBig } from './units.ts';

describe('units', () => {
  it('shows big amounts in kilos and litres', () => {
    expect(formatQty(18_500, 'g')).toBe('18.5 kg');
    expect(formatQty(750, 'ml')).toBe('750 ml');
    expect(formatQty(-1_250, 'ml')).toBe('-1.25 L');
    expect(formatQty(1_200, 'pc')).toBe('1,200 pcs');
  });

  it('converts what was typed in kilos to grams and back', () => {
    expect(fromBig(2.5, 'g')).toBe(2_500);
    expect(toBig(2_500, 'ml')).toBe(2.5);
    expect(fromBig(3, 'pc')).toBe(3);
  });

  it('prices per kilo and costs a recipe', () => {
    expect(costLabel(120, 'g')).toBe('₹1,200/kg');
    const costs = new Map([
      ['beans', 120],
      ['milk', 6],
    ]);
    expect(
      recipeCost(
        [
          { materialId: 'beans', qty: 18 },
          { materialId: 'milk', qty: 200 },
        ],
        costs,
      ),
    ).toBe(3_360);
  });
});
