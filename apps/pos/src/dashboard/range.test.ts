import { describe, expect, it } from 'vitest';
import { change, rangeDays } from './range.ts';

describe('rangeDays', () => {
  it('works out each range from today', () => {
    expect(rangeDays('today', '2026-12-20')).toEqual({ from: '2026-12-20', to: '2026-12-20' });
    expect(rangeDays('yesterday', '2026-12-01')).toEqual({ from: '2026-11-30', to: '2026-11-30' });
    expect(rangeDays('7d', '2026-12-03')).toEqual({ from: '2026-11-27', to: '2026-12-03' });
    expect(rangeDays('month', '2026-12-20')).toEqual({ from: '2026-12-01', to: '2026-12-20' });
    expect(rangeDays('lastMonth', '2027-03-15')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(rangeDays('lastMonth', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });
});

describe('change', () => {
  it('is a fraction of what came before, or nothing to compare', () => {
    expect(change(150, 100)).toBe(0.5);
    expect(change(50, 100)).toBe(-0.5);
    expect(change(50, 0)).toBeUndefined();
  });
});
