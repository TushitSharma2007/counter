import { describe, expect, it } from 'vitest';
import { presetRange } from './range.ts';

describe('presetRange', () => {
  it('covers the last 7 days including today', () => {
    expect(presetRange('week', '2026-12-02')).toEqual({ from: '2026-11-26', to: '2026-12-02' });
  });

  it('runs this month to date, and last month in full, across a year end', () => {
    expect(presetRange('month', '2026-12-02')).toEqual({ from: '2026-12-01', to: '2026-12-02' });
    expect(presetRange('lastMonth', '2027-01-15')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
    });
    expect(presetRange('lastMonth', '2027-03-10')).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
    });
  });
});
