// The monthly accounts workbook for the café's CA: one Google Sheet per outlet, a column per month.
// Counter fills it from what it records; the owner types into Counter only what it can't know
// (bank, supplier dues, loans, other assets and liabilities, capital, other drawings, fixed
// assets). Unlike the café's Excel template, drawings come off capital (not on), discounts come
// from the bills (not a fixed 0), and closing stock is next month's opening by construction.
import { z } from 'zod';
import type { CellFormat, SheetValue, Tab } from './client.ts';
import { colName, type DayTable } from './keep.ts';
import { asText, type SheetPart, wholeTab } from './layout.ts';

const Paise = z.number();
const MaybePaise = z.number().nullable();

const Month = z.object({
  month: z.string(),
  monthEnd: z.string(),
  billsPaise: Paise,
  discountPaise: Paise,
  gstPaise: Paise,
  payments: z.object({
    cash: Paise,
    upi: Paise,
    card: Paise,
    online: Paise,
    due: Paise,
    advance: Paise,
  }),
  platformFeesPaise: Paise,
  purchasesPaise: Paise,
  fromStorePaise: Paise,
  sentOutPaise: Paise,
  openingStockPaise: Paise,
  closingStockPaise: Paise,
  expenses: z.array(z.object({ category: z.string(), amountPaise: Paise })),
  drawerDrawingsPaise: Paise,
  cashInHandPaise: Paise,
  customerDuesPaise: Paise,
  advancesHeldPaise: Paise,
  fixedAssetsPaise: Paise,
  entries: z.object({
    bankPaise: MaybePaise,
    supplierDuesPaise: MaybePaise,
    loansPaise: MaybePaise,
    otherAssetsPaise: MaybePaise,
    otherLiabilitiesPaise: MaybePaise,
    capitalPaise: MaybePaise,
    drawingsPaise: MaybePaise,
  }),
});
export type AccountsMonth = z.infer<typeof Month>;

export const AccountsExport = z.object({
  orgName: z.string(),
  outletName: z.string(),
  gstScheme: z.string(),
  shownFrom: z.string(),
  today: z.string(),
  /** Every month since the outlet's first record, oldest first. */
  months: z.array(Month),
  days: z.array(
    z.object({
      day: z.string(),
      bills: z.number(),
      billsPaise: Paise,
      discountPaise: Paise,
      gstPaise: Paise,
      cashPaise: Paise,
      upiPaise: Paise,
      cardPaise: Paise,
      onlinePaise: Paise,
      duePaise: Paise,
      advancePaise: Paise,
    }),
  ),
  purchases: z.array(
    z.object({
      day: z.string(),
      vendor: z.string().nullable(),
      invoice: z.string().nullable(),
      amountPaise: Paise,
      note: z.string().nullable(),
    }),
  ),
  expenses: z.array(
    z.object({
      day: z.string(),
      category: z.string(),
      amountPaise: Paise,
      paidVia: z.string(),
      vendor: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  fixedAssets: z.array(
    z.object({
      name: z.string(),
      boughtOn: z.string(),
      costPaise: Paise,
      soldOn: z.string().nullable(),
    }),
  ),
  entries: z.array(
    z.object({
      month: z.string(),
      bankPaise: MaybePaise,
      supplierDuesPaise: MaybePaise,
      loansPaise: MaybePaise,
      otherAssetsPaise: MaybePaise,
      otherLiabilitiesPaise: MaybePaise,
      capitalPaise: MaybePaise,
      drawingsPaise: MaybePaise,
      note: z.string().nullable(),
    }),
  ),
});
export type AccountsExport = z.infer<typeof AccountsExport>;

/** A month's profit and loss, in paise. */
export interface MonthResult {
  grossSales: number;
  discounts: number;
  bills: number;
  gst: number;
  netSales: number;
  openingStock: number;
  purchases: number;
  fromStore: number;
  sentOut: number;
  closingStock: number;
  costOfGoods: number;
  grossProfit: number;
  expenses: Map<string, number>;
  platformFees: number;
  totalExpenses: number;
  netProfit: number;
}

export function profitAndLoss(m: AccountsMonth): MonthResult {
  const netSales = m.billsPaise - m.gstPaise;
  const costOfGoods =
    m.openingStockPaise +
    m.purchasesPaise +
    m.fromStorePaise -
    m.sentOutPaise -
    m.closingStockPaise;
  const grossProfit = netSales - costOfGoods;
  const expenses = new Map(m.expenses.map((e) => [e.category, e.amountPaise]));
  const totalExpenses = [...expenses.values()].reduce((s, v) => s + v, 0) + m.platformFeesPaise;
  return {
    grossSales: m.billsPaise + m.discountPaise,
    discounts: m.discountPaise,
    bills: m.billsPaise,
    gst: m.gstPaise,
    netSales,
    openingStock: m.openingStockPaise,
    purchases: m.purchasesPaise,
    fromStore: m.fromStorePaise,
    sentOut: m.sentOutPaise,
    closingStock: m.closingStockPaise,
    costOfGoods,
    grossProfit,
    expenses,
    platformFees: m.platformFeesPaise,
    totalExpenses,
    netProfit: grossProfit - totalExpenses,
  };
}

/** Months added up: flows summed, opening stock from the first month, closing from the last. */
export function combine(results: MonthResult[]): MonthResult {
  const first = results[0];
  const last = results.at(-1);
  const sum = (f: (r: MonthResult) => number) => results.reduce((s, r) => s + f(r), 0);
  const expenses = new Map<string, number>();
  for (const r of results) {
    for (const [k, v] of r.expenses) expenses.set(k, (expenses.get(k) ?? 0) + v);
  }
  const grossProfit = sum((r) => r.grossProfit);
  const totalExpenses = sum((r) => r.totalExpenses);
  return {
    grossSales: sum((r) => r.grossSales),
    discounts: sum((r) => r.discounts),
    bills: sum((r) => r.bills),
    gst: sum((r) => r.gst),
    netSales: sum((r) => r.netSales),
    openingStock: first?.openingStock ?? 0,
    purchases: sum((r) => r.purchases),
    fromStore: sum((r) => r.fromStore),
    sentOut: sum((r) => r.sentOut),
    closingStock: last?.closingStock ?? 0,
    costOfGoods: sum((r) => r.costOfGoods),
    grossProfit,
    expenses,
    platformFees: sum((r) => r.platformFees),
    totalExpenses,
    netProfit: grossProfit - totalExpenses,
  };
}

/** A month-end balance sheet, in paise. Owner-typed figures not given yet count as 0. */
export interface BalanceSheet {
  cash: number;
  bank: number | null;
  customerDues: number;
  stock: number;
  fixedAssets: number;
  otherAssets: number | null;
  totalAssets: number;
  supplierDues: number | null;
  advancesHeld: number;
  loans: number | null;
  otherLiabilities: number | null;
  totalLiabilities: number;
  capital: number | null;
  profitToDate: number;
  drawingsToDate: number;
  totalCapital: number;
  /** Assets less liabilities less capital: 0 once everything is entered. */
  difference: number;
}

/** Balance sheets for every month: profit and drawings to date run from the first month. */
export function balanceSheets(months: AccountsMonth[]): BalanceSheet[] {
  let profit = 0;
  let drawings = 0;
  return months.map((m) => {
    profit += profitAndLoss(m).netProfit;
    drawings += m.drawerDrawingsPaise + (m.entries.drawingsPaise ?? 0);
    const e = m.entries;
    const totalAssets =
      m.cashInHandPaise +
      (e.bankPaise ?? 0) +
      m.customerDuesPaise +
      m.closingStockPaise +
      m.fixedAssetsPaise +
      (e.otherAssetsPaise ?? 0);
    const totalLiabilities =
      (e.supplierDuesPaise ?? 0) +
      m.advancesHeldPaise +
      (e.loansPaise ?? 0) +
      (e.otherLiabilitiesPaise ?? 0);
    const totalCapital = (e.capitalPaise ?? 0) + profit - drawings;
    return {
      cash: m.cashInHandPaise,
      bank: e.bankPaise,
      customerDues: m.customerDuesPaise,
      stock: m.closingStockPaise,
      fixedAssets: m.fixedAssetsPaise,
      otherAssets: e.otherAssetsPaise,
      totalAssets,
      supplierDues: e.supplierDuesPaise,
      advancesHeld: m.advancesHeldPaise,
      loans: e.loansPaise,
      otherLiabilities: e.otherLiabilitiesPaise,
      totalLiabilities,
      capital: e.capitalPaise,
      profitToDate: profit,
      drawingsToDate: drawings,
      totalCapital,
      difference: totalAssets - totalLiabilities - totalCapital,
    };
  });
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-01" -> "Dec 2026". */
export const monthLabel = (month: string) =>
  `${MONTHS[Number(month.slice(5, 7)) - 1] ?? ''} ${month.slice(0, 4)}`;
/** "2026-12-14" -> "14 Dec 2026". */
const dayLabel = (day: string) =>
  `${String(Number(day.slice(8, 10)))} ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${day.slice(0, 4)}`;
/** The financial year a month is in: "2026-12-01" -> "FY 2026-27". */
export function financialYear(month: string): string {
  const y = Number(month.slice(0, 4));
  const start = Number(month.slice(5, 7)) >= 4 ? y : y - 1;
  return `FY ${String(start)}-${String(start + 1).slice(2)}`;
}

const rupees = (paise: number) => Math.round(paise) / 100;
const maybe = (paise: number | null): SheetValue => (paise === null ? '' : rupees(paise));

const TYPED = 'Typed in by the owner in Counter';

type Rule = 'sum' | 'first' | 'last' | 'formula' | 'none';
interface Line {
  label: string;
  key?: string;
  style?: 'bold' | 'red' | 'head' | 'diff';
  /** A figure from Counter, or a formula on this column (column letter, row of a key). */
  value?: (r: MonthResult) => SheetValue;
  formula?: (L: string, at: (key: string) => string) => string;
  /** In a year's total column: added up, the first or last month, or the same formula. */
  total?: Rule;
}

/** Row numbers (from 1) of each keyed line, with the header on row 1. */
const rowsOf = (lines: { key?: string }[]) => {
  const map = new Map<string, string>();
  lines.forEach((l, i) => {
    if (l.key) map.set(l.key, String(i + 2));
  });
  return (key: string) => map.get(key) ?? '1';
};

/**
 * Profit and loss: a column per month, and a total after each financial year's months. Every
 * worked-out line is a formula on the figures above it, so a figure typed in changes the rest.
 */
export function profitTab(data: AccountsExport): Tab {
  const shown = data.months.filter((m) => m.month >= data.shownFrom);
  const columns: { label: string; r: MonthResult; months?: [number, number] }[] = [];
  let group: MonthResult[] = [];
  let groupStart = 0;
  shown.forEach((m, i) => {
    const r = profitAndLoss(m);
    if (group.length === 0) groupStart = columns.length;
    columns.push({
      label:
        m.month.slice(0, 7) === data.today.slice(0, 7)
          ? `${monthLabel(m.month)} (so far)`
          : monthLabel(m.month),
      r,
    });
    group.push(r);
    const next = shown[i + 1];
    if (!next || financialYear(next.month) !== financialYear(m.month)) {
      columns.push({
        label: `${financialYear(m.month)} total`,
        r: combine(group),
        months: [groupStart, columns.length - 1],
      });
      group = [];
    }
  });
  const categories = [...new Set(shown.flatMap((m) => m.expenses.map((e) => e.category)))].sort();

  const lines: Line[] = [
    {
      label: 'Sales before discounts',
      key: 'gross',
      formula: (L, at) => `=${L}${at('bills')}+${L}${at('disc')}`,
      total: 'formula',
    },
    {
      label: 'Less: discounts given',
      key: 'disc',
      value: (r) => rupees(r.discounts),
      total: 'sum',
    },
    {
      label: 'Bills total (what customers paid)',
      key: 'bills',
      value: (r) => rupees(r.bills),
      total: 'sum',
    },
    { label: 'Less: GST collected', key: 'gst', value: (r) => rupees(r.gst), total: 'sum' },
    {
      label: 'Net sales',
      key: 'net',
      style: 'bold',
      formula: (L, at) => `=${L}${at('bills')}-${L}${at('gst')}`,
      total: 'formula',
    },
    { label: '' },
    { label: 'Opening stock', key: 'open', value: (r) => rupees(r.openingStock), total: 'first' },
    { label: 'Add: purchases', key: 'buy', value: (r) => rupees(r.purchases), total: 'sum' },
    {
      label: 'Add: received from the store',
      key: 'store',
      value: (r) => rupees(r.fromStore),
      total: 'sum',
    },
    {
      label: 'Less: sent to other outlets',
      key: 'sent',
      value: (r) => rupees(r.sentOut),
      total: 'sum',
    },
    {
      label: 'Less: closing stock',
      key: 'close',
      value: (r) => rupees(r.closingStock),
      total: 'last',
    },
    {
      label: 'Cost of goods used',
      key: 'cogs',
      style: 'bold',
      formula: (L, at) =>
        `=${L}${at('open')}+${L}${at('buy')}+${L}${at('store')}-${L}${at('sent')}-${L}${at('close')}`,
      // A year's cost of goods is its months' added up.
      total: 'sum',
    },
    { label: '' },
    {
      label: 'Gross profit',
      key: 'gp',
      style: 'bold',
      formula: (L, at) => `=${L}${at('net')}-${L}${at('cogs')}`,
      total: 'formula',
    },
    {
      label: 'Gross margin %',
      formula: (L, at) =>
        `=IF(${L}${at('net')}>0,ROUND(${L}${at('gp')}/${L}${at('net')}*100,1),"")`,
      total: 'formula',
    },
    { label: '' },
    ...categories.map((c, i): Line => ({
      label: `Expense: ${c}`,
      ...(i === 0 ? { key: 'exp1' } : {}),
      value: (r) => rupees(r.expenses.get(c) ?? 0),
      total: 'sum',
    })),
    {
      label: 'Zomato and Swiggy commission',
      key: 'fees',
      value: (r) => rupees(r.platformFees),
      total: 'sum',
    },
    {
      label: 'Total expenses',
      key: 'exp',
      style: 'bold',
      formula: (L, at) =>
        `=SUM(${L}${categories.length > 0 ? at('exp1') : at('fees')}:${L}${at('fees')})`,
      total: 'formula',
    },
    { label: '' },
    {
      label: 'Net profit (loss)',
      style: 'red',
      formula: (L, at) => `=${L}${at('gp')}-${L}${at('exp')}`,
      total: 'formula',
    },
  ];
  const at = rowsOf(lines);
  const formats: CellFormat[] = [{ row: 0, col: 0, cols: columns.length + 1, bold: true }];
  const values: SheetValue[][] = [['Profit and loss', ...columns.map((c) => c.label)]];
  lines.forEach((line, i) => {
    const n = String(i + 2);
    values.push([
      asText(line.label),
      ...columns.map((c, j): SheetValue => {
        if (line.label === '') return '';
        const L = colName(j + 1);
        if (c.months && line.total !== 'formula') {
          const [a, b] = c.months;
          const [first, last] = [colName(a + 1), colName(b + 1)];
          if (line.total === 'sum') return `=SUM(${first}${n}:${last}${n})`;
          if (line.total === 'first') return `=${first}${n}`;
          if (line.total === 'last') return `=${last}${n}`;
        }
        if (line.formula) return line.formula(L, at);
        return line.value ? line.value(c.r) : '';
      }),
    ]);
    if (line.style === 'bold')
      formats.push({ row: i + 1, col: 0, cols: columns.length + 1, bold: true });
    if (line.style === 'red') {
      formats.push({ row: i + 1, col: 0, bold: true });
      columns.forEach((c, j) => {
        formats.push({
          row: i + 1,
          col: j + 1,
          bold: true,
          ...(c.r.netProfit < 0 ? { red: true } : {}),
        });
      });
    }
  });
  columns.forEach((c, j) => {
    if (c.months) formats.push({ row: 0, col: j + 1, rows: values.length, bold: true });
  });
  return { title: 'Profit and loss', table: false, values, formats };
}

/** The balance sheet at each month's end; totals and the check line are formulas. */
export function balanceTab(data: AccountsExport): Tab {
  const all = balanceSheets(data.months);
  const shown = data.months
    .map((m, i) => ({ m, b: all[i] }))
    .filter(
      (x): x is { m: AccountsMonth; b: BalanceSheet } =>
        x.b !== undefined && x.m.month >= data.shownFrom,
    );
  interface BLine {
    label: string;
    key?: string;
    style?: 'bold' | 'head' | 'diff';
    value?: (b: BalanceSheet) => SheetValue;
    formula?: (L: string, at: (key: string) => string) => string;
  }
  const lines: BLine[] = [
    { label: 'What the outlet has', style: 'head' },
    { label: 'Cash in the drawers (last day close)', key: 'a1', value: (b) => rupees(b.cash) },
    { label: 'Bank balance *', value: (b) => maybe(b.bank) },
    { label: 'Customers owe (dues)', value: (b) => rupees(b.customerDues) },
    { label: 'Stock at cost', value: (b) => rupees(b.stock) },
    { label: 'Fixed assets at cost *', value: (b) => rupees(b.fixedAssets) },
    { label: 'Other assets *', key: 'a6', value: (b) => maybe(b.otherAssets) },
    {
      label: 'Total it has',
      key: 'has',
      style: 'bold',
      formula: (L, at) => `=SUM(${L}${at('a1')}:${L}${at('a6')})`,
    },
    { label: '' },
    { label: 'What the outlet owes', style: 'head' },
    { label: 'Suppliers not paid yet *', key: 'l1', value: (b) => maybe(b.supplierDues) },
    { label: 'Customer advances held', value: (b) => rupees(b.advancesHeld) },
    { label: 'Loans *', value: (b) => maybe(b.loans) },
    { label: 'Other money owed *', key: 'l4', value: (b) => maybe(b.otherLiabilities) },
    {
      label: 'Total it owes',
      key: 'owes',
      style: 'bold',
      formula: (L, at) => `=SUM(${L}${at('l1')}:${L}${at('l4')})`,
    },
    { label: '' },
    { label: 'Owner’s capital', style: 'head' },
    { label: 'Capital put in *', key: 'cap', value: (b) => maybe(b.capital) },
    { label: 'Add: profit to date', key: 'profit', value: (b) => rupees(b.profitToDate) },
    { label: 'Less: owner drawings to date', key: 'draw', value: (b) => rupees(b.drawingsToDate) },
    {
      label: 'Total capital',
      key: 'capital',
      style: 'bold',
      formula: (L, at) => `=N(${L}${at('cap')})+${L}${at('profit')}-${L}${at('draw')}`,
    },
    { label: '' },
    {
      label: 'Has, less owes, less capital (₹0 when complete)',
      style: 'diff',
      formula: (L, at) => `=${L}${at('has')}-${L}${at('owes')}-${L}${at('capital')}`,
    },
  ];
  const at = rowsOf(lines);
  const formats: CellFormat[] = [{ row: 0, col: 0, cols: shown.length + 1, bold: true }];
  const values: SheetValue[][] = [
    [
      'Balance sheet at month end',
      ...shown.map((x) =>
        x.m.monthEnd === data.today ? `${dayLabel(x.m.monthEnd)} (today)` : dayLabel(x.m.monthEnd),
      ),
    ],
  ];
  lines.forEach((line, i) => {
    values.push([
      asText(line.label),
      ...shown.map((x, j): SheetValue => {
        if (line.style === 'head' || line.label === '') return '';
        if (line.formula) return line.formula(colName(j + 1), at);
        return line.value ? line.value(x.b) : '';
      }),
    ]);
    if (line.style === 'bold' || line.style === 'head') {
      formats.push({ row: i + 1, col: 0, cols: shown.length + 1, bold: true });
    }
    if (line.style === 'diff') {
      formats.push({ row: i + 1, col: 0, bold: true });
      shown.forEach((x, j) => {
        if (x.b.difference !== 0) formats.push({ row: i + 1, col: j + 1, red: true });
      });
    }
  });
  values.push(
    [''],
    [`* ${TYPED}, under Google Sheets, Accounts. A month left blank uses the last figure typed.`],
  );
  return { title: 'Balance sheet', table: false, values, formats };
}

/** The CA workbook's tabs, in order. Daily sales, Purchases and Expenses keep the café's changes. */
export function accountsSheet(data: AccountsExport, now: Date): SheetPart[] {
  const shown = data.months.filter((m) => m.month >= data.shownFrom);
  const updated = new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(now);
  const fromMonth = shown[0]?.month ?? data.shownFrom;
  const daily: DayTable = {
    title: 'Daily sales',
    header: [
      'Day',
      'Bills',
      'Bills total',
      'Cash',
      'UPI',
      'Card',
      'Zomato and Swiggy',
      'On due',
      'From advances',
      'Discounts',
      'GST',
      'Net sales',
    ],
    sums: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    rows: data.days.map((d) => ({
      day: d.day,
      cells: (n) => [
        d.day,
        d.bills,
        rupees(d.billsPaise),
        rupees(d.cashPaise),
        rupees(d.upiPaise),
        rupees(d.cardPaise),
        rupees(d.onlinePaise),
        rupees(d.duePaise),
        rupees(d.advancePaise),
        rupees(d.discountPaise),
        rupees(d.gstPaise),
        `=C${String(n)}-K${String(n)}`,
      ],
    })),
  };
  const purchases: DayTable = {
    title: 'Purchases',
    header: ['Day', 'Supplier', 'Invoice', 'Amount', 'Note'],
    sums: [3],
    rows: data.purchases.map((p) => ({
      day: p.day,
      cells: () => [
        p.day,
        asText(p.vendor),
        asText(p.invoice),
        rupees(p.amountPaise),
        asText(p.note),
      ],
    })),
  };
  const expenses: DayTable = {
    title: 'Expenses',
    header: ['Day', 'Category', 'Amount', 'Paid by', 'Paid to', 'Note'],
    sums: [2],
    rows: data.expenses.map((e) => ({
      day: e.day,
      cells: () => [
        e.day,
        asText(e.category),
        rupees(e.amountPaise),
        e.paidVia === 'upi' ? 'UPI' : e.paidVia.charAt(0).toUpperCase() + e.paidVia.slice(1),
        asText(e.vendor),
        asText(e.note),
      ],
    })),
  };
  const whole = (tab: Tab): SheetPart => ({ kind: 'whole', tab });
  return [
    whole({
      title: 'Read me',
      table: false,
      values: [
        [asText(`${data.orgName} · ${data.outletName} · Monthly accounts`)],
        [`For the CA. Updated by Counter on ${updated}.`],
        [
          `Months ${monthLabel(fromMonth)} to ${monthLabel(data.today)}. The month still running is up to today.`,
        ],
        [''],
        [
          'Counter fills in sales, discounts, GST, purchases, stock, expenses, Zomato and Swiggy commission, cash counted at day close, customer dues and advances, and cash the owner took from the drawer.',
        ],
        [
          `${TYPED}: bank balance, suppliers not paid, loans, other assets, other money owed, capital put in, other drawings and fixed assets. Ask your CA whether money put in is capital or a loan, and type it in the right place.`,
        ],
        [
          'Stock is valued at the last price paid. Each month’s closing stock is the next month’s opening stock.',
        ],
        [
          'GST collected is shown separately and is not in net sales. Fixed assets are at cost; depreciation, interest and tax are left to the CA.',
        ],
        [
          'Totals, net sales, cost of goods, profit and the balance sheet totals are formulas. Daily sales, Purchases and Expenses keep what you type for days before yesterday; Counter rewrites only today and yesterday there and adds missing days.',
        ],
        [
          'Profit and loss, Balance sheet, Stock, Fixed assets and Owner entries are rewritten every hour from Counter. Add your own tabs for notes; Counter leaves them alone.',
        ],
        [''],
        ['A bookkeeping record, not an audited balance sheet.'],
      ],
      formats: [{ row: 0, col: 0, bold: true }],
    }),
    whole(profitTab(data)),
    whole(balanceTab(data)),
    whole({
      title: 'Stock',
      table: true,
      values: [
        [
          'Month',
          'Opening stock',
          'Purchases',
          'From the store',
          'Sent out',
          'Closing stock',
          'Used (cost of goods)',
        ],
        ...shown.map((m, i) => {
          const r = profitAndLoss(m);
          const n = String(i + 2);
          return [
            monthLabel(m.month),
            rupees(r.openingStock),
            rupees(r.purchases),
            rupees(r.fromStore),
            rupees(r.sentOut),
            rupees(r.closingStock),
            `=B${n}+C${n}+D${n}-E${n}-F${n}`,
          ];
        }),
      ],
    }),
    { kind: 'kept', table: daily },
    { kind: 'kept', table: purchases },
    { kind: 'kept', table: expenses },
    whole({
      title: 'Fixed assets',
      table: true,
      values: [
        ['Asset', 'Bought on', 'Cost', 'Sold or thrown away on'],
        ...data.fixedAssets.map((f) => [
          asText(f.name),
          f.boughtOn,
          rupees(f.costPaise),
          f.soldOn ?? '',
        ]),
      ],
    }),
    whole({
      title: 'Owner entries',
      table: true,
      values: [
        [
          'Month',
          'Bank balance',
          'Suppliers not paid',
          'Loans',
          'Other assets',
          'Other money owed',
          'Capital put in',
          'Other drawings',
          'Note',
        ],
        ...data.entries.map((e) => [
          monthLabel(e.month),
          maybe(e.bankPaise),
          maybe(e.supplierDuesPaise),
          maybe(e.loansPaise),
          maybe(e.otherAssetsPaise),
          maybe(e.otherLiabilitiesPaise),
          maybe(e.capitalPaise),
          maybe(e.drawingsPaise),
          asText(e.note),
        ]),
      ],
    }),
  ];
}

export function accountsTabs(data: AccountsExport, now: Date): Tab[] {
  return accountsSheet(data, now).map(wholeTab);
}
