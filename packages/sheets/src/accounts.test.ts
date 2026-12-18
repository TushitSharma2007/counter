import { describe, expect, it } from 'vitest';
import {
  accountsTabs,
  balanceSheets,
  financialYear,
  profitAndLoss,
  type AccountsExport,
  type AccountsMonth,
} from './accounts.ts';
import type { SheetValue } from './client.ts';

const month = (over: Partial<AccountsMonth> = {}): AccountsMonth => ({
  month: '2026-12-01',
  monthEnd: '2026-12-31',
  billsPaise: 315000,
  discountPaise: 5000,
  gstPaise: 15000,
  payments: { cash: 105000, upi: 210000, card: 0, online: 0, due: 0, advance: 0 },
  platformFeesPaise: 2000,
  purchasesPaise: 300000,
  fromStorePaise: 100000,
  sentOutPaise: 0,
  openingStockPaise: 600000,
  closingStockPaise: 900000,
  expenses: [
    { category: 'Rent', amountPaise: 10000 },
    { category: 'Milk & dairy', amountPaise: 5000 },
  ],
  drawerDrawingsPaise: 50000,
  cashInHandPaise: 260000,
  customerDuesPaise: 0,
  advancesHeldPaise: 0,
  fixedAssetsPaise: 0,
  entries: {
    bankPaise: null,
    supplierDuesPaise: null,
    loansPaise: null,
    otherAssetsPaise: null,
    otherLiabilitiesPaise: null,
    capitalPaise: null,
    drawingsPaise: null,
  },
  ...over,
});

/** Works out a cell of a tab: numbers, blanks, + and - of cells, SUM, N() and plain references. */
function evaluate(values: SheetValue[][], col: number, row: number): number {
  const cell = (ref: string): number => {
    const m = /^([A-Z]+)(\d+)$/.exec(ref);
    if (!m) throw new Error(`bad ref ${ref}`);
    const c = (m[1] ?? 'A').charCodeAt(0) - 65;
    return evaluate(values, c, Number(m[2]) - 1);
  };
  const v = values[row]?.[col];
  if (v === undefined || v === '') return 0;
  if (typeof v === 'number') return v;
  if (!v.startsWith('=')) return 0;
  const term = (t: string): number => {
    const sum = /^SUM\(([A-Z]+)(\d+):([A-Z]+)(\d+)\)$/.exec(t);
    if (sum) {
      let total = 0;
      for (let c = (sum[1] ?? 'A').charCodeAt(0); c <= (sum[3] ?? 'A').charCodeAt(0); c++) {
        for (let r = Number(sum[2]); r <= Number(sum[4]); r++) {
          total += cell(`${String.fromCharCode(c)}${String(r)}`);
        }
      }
      return total;
    }
    const n = /^N\(([A-Z]+\d+)\)$/.exec(t);
    return cell(n ? (n[1] ?? '') : t);
  };
  let total = 0;
  for (const m of v.slice(1).matchAll(/([+-]?)([^+-]+)/g)) {
    total += (m[1] === '-' ? -1 : 1) * term(m[2] ?? '');
  }
  return Math.round(total * 100) / 100;
}

describe('monthly accounts', () => {
  it('works out the profit and loss, discounts from the bills and GST kept apart', () => {
    const r = profitAndLoss(month());
    expect(r.grossSales).toBe(320000);
    expect(r.netSales).toBe(300000);
    expect(r.costOfGoods).toBe(100000); // 6,000 + 3,000 + 1,000 - 9,000
    expect(r.grossProfit).toBe(200000);
    expect(r.totalExpenses).toBe(17000);
    expect(r.netProfit).toBe(183000);
  });

  it('takes drawings off capital, and balances once everything is in', () => {
    // A month whose numbers tie: the owner put in ₹1,000 of stock as capital, nothing sold.
    const quiet = month({
      billsPaise: 0,
      discountPaise: 0,
      gstPaise: 0,
      platformFeesPaise: 0,
      purchasesPaise: 0,
      fromStorePaise: 0,
      openingStockPaise: 100000,
      closingStockPaise: 100000,
      expenses: [],
      drawerDrawingsPaise: 20000,
      cashInHandPaise: 0,
      entries: { ...month().entries, capitalPaise: 100000, bankPaise: -20000 },
    });
    const [b] = balanceSheets([quiet]);
    expect(b?.drawingsToDate).toBe(20000);
    expect(b?.totalCapital).toBe(80000);
    expect(b?.totalAssets).toBe(80000);
    expect(b?.difference).toBe(0);
  });

  it('adds profit and drawings up from the first month', () => {
    const bs = balanceSheets([
      month({ month: '2026-11-01' }),
      month({ entries: { ...month().entries, drawingsPaise: 10000 } }),
    ]);
    expect(bs[1]?.profitToDate).toBe(366000);
    expect(bs[1]?.drawingsToDate).toBe(110000);
  });

  it('names financial years from April', () => {
    expect(financialYear('2026-12-01')).toBe('FY 2026-27');
    expect(financialYear('2027-03-01')).toBe('FY 2026-27');
    expect(financialYear('2027-04-01')).toBe('FY 2027-28');
  });

  it('lays the workbook out with a column a month and a year total', () => {
    const data: AccountsExport = {
      orgName: 'Coffee Century',
      outletName: '10 No.',
      gstScheme: 'regular',
      shownFrom: '2026-11-01',
      today: '2026-12-14',
      months: [
        month({ month: '2026-11-01', monthEnd: '2026-11-30' }),
        month({ monthEnd: '2026-12-14' }),
      ],
      days: [],
      purchases: [],
      expenses: [],
      fixedAssets: [],
      entries: [],
    };
    const tabs = accountsTabs(data, new Date('2026-12-14T06:00:00Z'));
    expect(tabs.map((t) => t.title)).toEqual([
      'Read me',
      'Profit and loss',
      'Balance sheet',
      'Stock',
      'Daily sales',
      'Purchases',
      'Expenses',
      'Fixed assets',
      'Owner entries',
    ]);
    const pl = tabs[1]?.values ?? [];
    expect(pl[0]).toEqual(['Profit and loss', 'Nov 2026', 'Dec 2026 (so far)', 'FY 2026-27 total']);
    // Worked-out lines are formulas; working them out gives the same figures as before.
    const net = pl.find((r) => r[0] === 'Net profit (loss)');
    expect(String(net?.[1])).toMatch(/^=B\d+-B\d+$/);
    expect([1, 2, 3].map((c) => evaluate(pl, c, pl.indexOf(net ?? [])))).toEqual([
      1830, 1830, 3660,
    ]);
    const opening = pl.find((r) => r[0] === 'Opening stock');
    expect(opening).toEqual([
      'Opening stock',
      6000,
      6000,
      `=B${String(pl.indexOf(opening ?? []) + 1)}`,
    ]);
    const bs = tabs[2]?.values ?? [];
    expect(bs[0]).toEqual(['Balance sheet at month end', '30 Nov 2026', '14 Dec 2026 (today)']);
    expect(bs.find((r) => r[0] === 'Bank balance *')).toEqual(['Bank balance *', '', '']);
    const check = bs.findIndex((r) => String(r[0]).startsWith('Has, less owes'));
    const sheets = balanceSheets(data.months);
    expect([1, 2].map((c) => evaluate(bs, c, check))).toEqual(
      sheets.map((b) => b.difference / 100),
    );
    // Daily sales keep the café's changes: Total row and header on top.
    expect(tabs[4]?.values[0]?.[0]).toBe('Total');
  });
});
