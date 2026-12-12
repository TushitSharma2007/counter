import type { ReportExtras, SalesReport } from '@repo/db';
import { describe, expect, it } from 'vitest';
import { executiveReport, executiveSheet } from './executive.ts';

const report = {
  summary: {
    bills: 3,
    salesPaise: 44700,
    itemTotalPaise: 49600,
    discountPaise: 4900,
    taxablePaise: 42571,
    cgstPaise: 1064,
    sgstPaise: 1065,
    roundOffPaise: 0,
    voids: 1,
    voidPaise: 14900,
    discountedBills: 1,
  },
} as SalesReport;

const extras: ReportExtras = {
  payments: { cash: 29800, upi: 14900, card: 0, due: 0, advance: 0, online: 0 },
  receipts: { duesPaise: 0, advancesPaise: 0, refundsPaise: 0 },
  expenses: {
    totalPaise: 30000,
    fromDrawerPaise: 30000,
    categories: [{ category: 'Milk', amountPaise: 30000 }],
  },
  drawers: {
    closed: 1,
    open: 1,
    openingPaise: 200000,
    expectedPaise: 204900,
    countedPaise: 204000,
  },
  orderTypes: [{ type: 'counter', channel: null, bills: 3, salesPaise: 44700 }],
  variants: [],
  counters: [],
  kotChanges: [],
  rewards: [],
};

describe('executiveReport', () => {
  it('adds up sales, payments, drawers and expenses', () => {
    const sections = executiveReport(report, extras);
    expect(sections.map((s) => s.title)).toEqual([
      'Sales',
      'How bills were paid',
      'Order types',
      'Cash in drawers',
      'Expenses',
    ]);
    const sales = sections[0]?.lines ?? [];
    expect(sales.find((l) => l.label === 'Average bill')?.paise).toBe(14900);
    expect(sales.find((l) => l.label === 'Voided')).toMatchObject({
      paise: 14900,
      note: '1 bill',
      warn: true,
    });
    const drawers = sections[3]?.lines ?? [];
    expect(drawers.find((l) => l.label === 'Short')).toMatchObject({ paise: 900, warn: true });
    expect(drawers.find((l) => l.label === 'Drawers not closed')?.count).toBe(1);
  });

  it('compares cash only once a drawer has closed', () => {
    const sections = executiveReport(report, {
      ...extras,
      drawers: { closed: 0, open: 2, openingPaise: 200000, expectedPaise: 0, countedPaise: 0 },
    });
    const labels = sections.find((s) => s.title === 'Cash in drawers')?.lines.map((l) => l.label);
    expect(labels).toEqual(['Opening cash', 'Drawers not closed']);
  });

  it('shows only sales until the rest has loaded', () => {
    expect(executiveReport(report, undefined).map((s) => s.title)).toEqual(['Sales']);
  });

  it('writes a sheet with discounts as minus amounts', () => {
    const sheet = executiveSheet(executiveReport(report, extras), [
      'Demo Coffee Co.',
      'All outlets · Today',
    ]);
    expect(sheet.title).toEqual(['Demo Coffee Co. · Summary', 'All outlets · Today']);
    expect(sheet.rows).toContainEqual(['Sales', 'Discounts', '-49.00', '1 bill']);
    expect(sheet.rows).toContainEqual(['Sales', 'Bills', 3, undefined]);
  });
});
