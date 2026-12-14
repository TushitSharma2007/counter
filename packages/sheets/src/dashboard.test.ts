import { describe, expect, it } from 'vitest';
import { AccountsExport } from './accounts.ts';
import { dailyTab, dashboardTabs, dayLines, sundayOf, weeklyTab } from './dashboard.ts';
import { OutletExport } from './layout.ts';

const day = (d: string, salesPaise: number, extra: Record<string, number> = {}) => ({
  day: d,
  bills: 10,
  salesPaise,
  cashPaise: salesPaise,
  upiPaise: 0,
  cardPaise: 0,
  duePaise: 0,
  advancePaise: 0,
  duesReceivedPaise: 0,
  discountPaise: 0,
  taxPaise: 0,
  voids: 0,
  voidPaise: 0,
  expensesPaise: 0,
  ...extra,
});

const close = (d: string, expectedPaise: number, countedPaise: number | null) => ({
  day: d,
  counter: 'T1',
  openedBy: 'Ravi',
  closedBy: 'Ravi',
  closedAt: `${d}T17:30:00Z`,
  openingPaise: 0,
  openingCount: null,
  closingCount: null,
  expectedPaise,
  countedPaise,
  expectedUpiPaise: 0,
  countedUpiPaise: null,
  expectedCardPaise: 0,
  countedCardPaise: null,
});

const target = (d: string, dayTargetPaise: number) => ({
  day: d,
  weekStart: sundayOf(d),
  weekTargetPaise: dayTargetPaise * 7,
  dayTargetPaise,
  salesPaise: 0,
  weekSalesPaise: 0,
});

const base = {
  orgName: 'Coffee Century',
  from: '2026-11-01',
  to: '2026-12-15',
  items: [],
  categories: [],
  stock: [],
  expenses: [],
};

const mpNagar = OutletExport.parse({
  ...base,
  outletName: 'MP Nagar',
  outletCode: 'MPN',
  days: [
    day('2026-12-14', 1000000, { discountPaise: 5000, duePaise: 14900, expensesPaise: 20000 }),
    day('2026-12-15', 800000, { duesReceivedPaise: 14900 }),
    day('2026-12-12', 500000),
  ],
  closes: [close('2026-12-14', 400000, 390000), close('2026-12-15', 300000, null)],
  timings: [
    {
      day: '2026-12-15',
      shouldOpenAt: '08:00',
      openedAt: '2026-12-15T02:50:00Z',
      openedBy: 'Ravi',
      lateMinutes: 20,
      shouldCloseAt: null,
      closedAt: null,
      closedBy: null,
      closeMinutes: null,
    },
  ],
  targets: [target('2026-12-14', 900000), target('2026-12-15', 900000)],
});

const arera = OutletExport.parse({
  ...base,
  outletName: 'Arera Colony',
  outletCode: 'ARC',
  days: [day('2026-12-15', 600000)],
  closes: [close('2026-12-15', 200000, 205000)],
});

const books = AccountsExport.parse({
  orgName: 'Coffee Century',
  outletName: 'MP Nagar',
  gstScheme: 'regular',
  shownFrom: '2026-04-01',
  today: '2026-12-15',
  months: [],
  days: [],
  expenses: [],
  purchases: [
    { day: '2026-12-14', vendor: 'Milk Co', invoice: null, amountPaise: 120000, note: null },
  ],
  fixedAssets: [],
  entries: [],
});

const outlets = [
  { name: 'Arera Colony', data: arera },
  { name: 'MP Nagar', data: mpNagar, accounts: books },
];

describe('owner dashboard', () => {
  it('starts weeks on Sunday', () => {
    expect(sundayOf('2026-12-15')).toBe('2026-12-13');
    expect(sundayOf('2026-12-13')).toBe('2026-12-13');
    expect(sundayOf('2026-12-12')).toBe('2026-12-06');
  });

  it('puts each outlet’s day on one line: short, dues, purchases and lateness', () => {
    const lines = dayLines(outlets);
    expect(lines.map((l) => `${l.day} ${l.outlet}`)).toEqual([
      '2026-12-15 Arera Colony',
      '2026-12-15 MP Nagar',
      '2026-12-14 MP Nagar',
      '2026-12-12 MP Nagar',
    ]);
    const mp14 = lines[2];
    expect(mp14?.shortPaise).toBe(-10000);
    expect(mp14?.purchasesPaise).toBe(120000);
    expect(mp14?.duePaise).toBe(14900);
    // A drawer not counted yet doesn't make the day short.
    expect(lines[1]?.shortPaise).toBeNull();
    expect(lines[1]?.lateMinutes).toBe(20);
    expect(lines[0]?.shortPaise).toBe(5000);
  });

  it('adds up each week per outlet and for every outlet, red where short or under target', () => {
    const tab = weeklyTab(outlets, dayLines(outlets));
    const rows = tab.values.slice(1);
    expect(rows.map((r) => `${String(r[0])} ${String(r[1])}`)).toEqual([
      '2026-12-13 Arera Colony',
      '2026-12-13 MP Nagar',
      '2026-12-13 All outlets',
      '2026-12-06 MP Nagar',
      '2026-12-06 All outlets',
    ]);
    const mp = rows[1] ?? [];
    expect(mp[2]).toBe(18000); // sales
    expect(mp[4]).toBe(18000); // target, two days at 9,000
    expect(mp[5]).toBe('100%');
    expect(mp[9]).toBe(-100); // short
    expect(mp[11]).toBe(1200); // purchases
    expect(mp[12]).toBe(1); // a day opened late
    expect(mp[13]).toBe(20);
    expect(rows[2]?.[2]).toBe(24000);
    expect(tab.formats).toContainEqual({ row: 2, col: 9, red: true });
  });

  it('lists every day with the time the outlet opened', () => {
    const tab = dailyTab(dayLines(outlets));
    expect(tab.values[0]?.slice(-2)).toEqual(['Opened at', 'Minutes late']);
    expect(String(tab.values[2]?.[12])).toMatch(/8:20/);
    expect(tab.values[2]?.[13]).toBe(20);
  });

  it('makes the tabs in order, with today and this week for every outlet', () => {
    const tabs = dashboardTabs('Coffee Century', outlets, new Date('2026-12-15T10:00:00Z'));
    expect(tabs.map((t) => t.title)).toEqual(['Read me', 'Today and this week', 'Weekly', 'Daily']);
    const summary = tabs[1]?.values ?? [];
    const today = summary.filter((r) => r[0] === 'Today');
    expect(today.map((r) => r[1])).toEqual(['Arera Colony', 'MP Nagar', 'All outlets']);
    expect(today[2]?.[2]).toBe(14000);
  });
});
