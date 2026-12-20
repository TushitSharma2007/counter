import type { StockLevel, StockReportRow } from '@repo/db';
import { describe, expect, it } from 'vitest';
import { countCalendar, daysLeft, monthOf } from './overview';

const level = (materialId: string, name: string, qty: number): StockLevel => ({
  outletId: 'o',
  outletName: 'O',
  materialId,
  name,
  unit: 'ml',
  qty,
  isLow: false,
  lowStockAt: 0,
  costPaisePerUnit: 0,
  valuePaise: 0,
  lastAt: null,
});
const used = (materialId: string, sold: number, wasted = 0): StockReportRow => ({
  materialId,
  name: '',
  unit: 'ml',
  madeHere: false,
  costPaisePerUnit: 0,
  opening: 0,
  purchased: 0,
  received: 0,
  made: 0,
  sold,
  usedInBatches: 0,
  wasted,
  sent: 0,
  countDifference: 0,
  closing: 0,
  soldCostPaise: 0,
  wastedCostPaise: 0,
  countCostPaise: 0,
  openingValuePaise: 0,
  closingValuePaise: 0,
});

describe('daysLeft', () => {
  it('lasts stock over 14 days of use, soonest first, leaving out what is not used', () => {
    const rows = daysLeft(
      [used('milk', 14000), used('syrup', 1400, 0), used('beans', 1260, 140)],
      [
        level('milk', 'Milk', 3500),
        level('syrup', 'Syrup', 2000),
        level('beans', 'Beans', 0),
        level('cups', 'Cups', 50),
      ],
    );
    expect(rows.map((r) => [r.name, r.days])).toEqual([
      ['Beans', 0],
      ['Milk', 3],
      ['Syrup', 20],
    ]);
  });
  it('counts below zero as none left', () => {
    expect(daysLeft([used('milk', 1400)], [level('milk', 'Milk', -50)])[0]?.days).toBe(0);
  });
});

describe('countCalendar', () => {
  it('marks counted, missed, today and days ahead', () => {
    const days = countCalendar('2026-02-03', ['2026-02-01']);
    expect(days).toHaveLength(28);
    expect(days.slice(0, 4).map((d) => d.state)).toEqual(['counted', 'missed', 'today', 'ahead']);
  });
  it('today counted is counted', () => {
    expect(countCalendar('2026-12-21', ['2026-12-21'])[20]?.state).toBe('counted');
  });
});

describe('monthOf', () => {
  it('gives the whole month', () => {
    expect(monthOf('2026-12-21')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthOf('2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
