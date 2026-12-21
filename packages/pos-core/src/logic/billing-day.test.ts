import { describe, expect, it } from 'vitest';
import { billingDay, daysBetween } from './order';

// 4 am day close. 21 Dec 2026, 11 pm IST = 17:30 UTC.
const at = (ist: string) => new Date(`${ist}+05:30`).toISOString();

describe('billingDay', () => {
  it('keeps the drawer’s day on the same day', () => {
    expect(billingDay('2026-12-21', at('2026-12-21T23:00:00'))).toBe('2026-12-21');
  });
  it('keeps a late night on the day it started, even past the day-close hour', () => {
    expect(billingDay('2026-12-21', at('2026-12-22T02:00:00'))).toBe('2026-12-21');
    expect(billingDay('2026-12-21', at('2026-12-22T11:00:00'))).toBe('2026-12-21');
  });
  it('lets go of a drawer forgotten for more than a day', () => {
    expect(billingDay('2026-12-18', at('2026-12-20T13:00:00'))).toBeUndefined();
    expect(billingDay('2026-12-18', at('2026-12-21T18:00:00'))).toBeUndefined();
  });
  it('has no day without a drawer', () => {
    expect(billingDay(undefined, at('2026-12-21T12:00:00'))).toBeUndefined();
  });
});

describe('daysBetween', () => {
  it('counts whole days across a month end', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toBe(3);
    expect(daysBetween('2026-12-21', '2026-12-21')).toBe(0);
  });
});
