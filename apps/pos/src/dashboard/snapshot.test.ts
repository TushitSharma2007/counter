import type { SnapshotOutlet } from '@repo/db';
import { describe, expect, it } from 'vitest';
import { captureRate, groupDays, grossSales, ordersAov, outletStanding } from './snapshot.ts';

const day = (
  d: string,
  salesPaise: number,
  bills: number,
  counterBills = bills,
  withPhone = 0,
) => ({
  day: d,
  salesPaise,
  bills,
  counterBills,
  withPhone,
});
const DAYS = ['2026-12-16', '2026-12-09', '2026-12-02', '2026-11-25'];
const outlet = (
  id: string,
  sales: number[],
  bills: number[],
  phones = [0, 0, 0, 0],
): SnapshotOutlet => ({
  id,
  name: id,
  code: id,
  days: DAYS.map((d, i) => day(d, sales[i] ?? 0, bills[i] ?? 0, bills[i] ?? 0, phones[i] ?? 0)),
});

describe('daily snapshot', () => {
  const a = outlet('A', [30_000, 20_000, 10_000, 0], [3, 2, 1, 0], [2, 0, 0, 0]);
  const b = outlet('B', [10_000, 10_000, 20_000, 0], [1, 1, 2, 0], [0, 0, 0, 0]);
  const group = groupDays([a, b]);

  it('adds the outlets up day by day', () => {
    expect(group[0]).toEqual(day('2026-12-16', 40_000, 4, 4, 2));
    expect(group[3]?.salesPaise).toBe(0);
  });

  it('compares the day with the weeks before that had sales, oldest bar first', () => {
    const g = grossSales(group);
    expect(g.averagePaise).toBe(30_000);
    expect(g.change).toBeCloseTo(1 / 3);
    expect(g.bars.map((x) => x.day)).toEqual([...DAYS].reverse());
    expect(g.bars.at(-1)?.isDay).toBe(true);
  });

  it('has no change when nothing was sold before', () => {
    expect(grossSales([day('d', 100, 1)]).change).toBeUndefined();
  });

  it('ranks outlets against the average outlet', () => {
    const s = outletStanding([b, a]);
    expect(s.averagePaise).toBe(20_000);
    expect(s.rows.map((r) => [r.name, r.change])).toEqual([
      ['A', 0.5],
      ['B', -0.5],
    ]);
  });

  it('works out orders and average order value against last week', () => {
    const o = ordersAov(group);
    expect(o).toMatchObject({
      bills: 4,
      lastWeekBills: 3,
      aovPaise: 10_000,
      lastWeekAovPaise: 10_000,
    });
    expect(o.aovChange).toBe(0);
  });

  it('counts the capture rate on counter bills only', () => {
    expect(captureRate(day('d', 0, 5, 4, 1))).toBe(0.25);
    expect(captureRate(day('d', 0, 2, 0, 0))).toBeUndefined();
  });
});
