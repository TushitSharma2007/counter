import { describe, expect, it } from 'vitest';
import { dayTarget, percentOf, weekPace, weekStart } from './target.ts';

describe('weekly sales target', () => {
  it('starts the week on Sunday', () => {
    expect(weekStart('2026-12-14')).toBe('2026-12-13'); // Monday
    expect(weekStart('2026-12-13')).toBe('2026-12-13'); // Sunday
    expect(weekStart('2026-12-19')).toBe('2026-12-13'); // Saturday
    expect(weekStart('2027-01-01')).toBe('2026-12-27'); // across the year
  });
  it('gives each day a seventh', () => {
    expect(dayTarget(7_000_000)).toBe(1_000_000);
    expect(dayTarget(100)).toBe(14);
  });
  it('rounds the per cent down, and is 0 with no target', () => {
    expect(percentOf(999, 1000)).toBe(99);
    expect(percentOf(1500, 1000)).toBe(150);
    expect(percentOf(500, null)).toBe(0);
  });
  it('paces the week day by day', () => {
    expect(weekPace(7_000_000, '2026-12-13')).toBe(1_000_000); // Sunday
    expect(weekPace(7_000_000, '2026-12-15')).toBe(3_000_000); // Tuesday
    expect(weekPace(7_000_000, '2026-12-19')).toBe(7_000_000); // Saturday
  });
});
