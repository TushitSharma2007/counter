// The monthly accounts workbook for the café's CA: one Google Sheet per outlet, a column per month.
// Counter fills it from what it records; the owner types into Counter only what it can't know
// (bank, supplier dues, loans, other assets and liabilities, capital, other drawings, fixed
// assets). Unlike the café's Excel template, drawings come off capital (not on), discounts come
// from the bills (not a fixed 0), and closing stock is next month's opening by construction.
import { z } from 'zod';
import type { CellFormat, SheetValue, Tab } from './client.ts';
import { asText } from './layout.ts';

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

/** Profit and loss: a column per month, and a total after each financial year's months. */
export function profitTab(data: AccountsExport): Tab {
  const shown = data.months.filter((m) => m.month >= data.shownFrom);
  const columns: { label: string; r: MonthResult }[] = [];
  let group: MonthResult[] = [];
  shown.forEach((m, i) => {
    const r = profitAndLoss(m);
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
      columns.push({ label: `${financialYear(m.month)} total`, r: combine(group) });
      group = [];
    }
  });
  const categories = [...new Set(shown.flatMap((m) => m.expenses.map((e) => e.category)))].sort();

  const rows: [string, (r: MonthResult) => SheetValue, ('bold' | 'red')?][] = [
    ['Sales before discounts', (r) => rupees(r.grossSales)],
    ['Less: discounts given', (r) => rupees(r.discounts)],
    ['Bills total (what customers paid)', (r) => rupees(r.bills)],
    ['Less: GST collected', (r) => rupees(r.gst)],
    ['Net sales', (r) => rupees(r.netSales), 'bold'],
    ['', () => ''],
    ['Opening stock', (r) => rupees(r.openingStock)],
    ['Add: purchases', (r) => rupees(r.purchases)],
    ['Add: received from the store', (r) => rupees(r.fromStore)],
    ['Less: sent to other outlets', (r) => rupees(r.sentOut)],
    ['Less: closing stock', (r) => rupees(r.closingStock)],
    ['Cost of goods used', (r) => rupees(r.costOfGoods), 'bold'],
    ['', () => ''],
    ['Gross profit', (r) => rupees(r.grossProfit), 'bold'],
    [
      'Gross margin %',
      (r) => (r.netSales > 0 ? Math.round((r.grossProfit / r.netSales) * 1000) / 10 : ''),
    ],
    ['', () => ''],
    ...categories.map((c): [string, (r: MonthResult) => SheetValue] => [
      `Expense: ${c}`,
      (r) => rupees(r.expenses.get(c) ?? 0),
    ]),
    ['Zomato and Swiggy commission', (r) => rupees(r.platformFees)],
    ['Total expenses', (r) => rupees(r.totalExpenses), 'bold'],
    ['', () => ''],
    ['Net profit (loss)', (r) => rupees(r.netProfit), 'red'],
  ];
  const formats: CellFormat[] = [{ row: 0, col: 0, cols: columns.length + 1, bold: true }];
  const values: SheetValue[][] = [['Profit and loss', ...columns.map((c) => c.label)]];
  rows.forEach(([label, f, style], i) => {
    values.push([asText(label), ...columns.map((c) => (label === '' ? '' : f(c.r)))]);
    if (style === 'bold')
      formats.push({ row: i + 1, col: 0, cols: columns.length + 1, bold: true });
    if (style === 'red') {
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
    if (c.label.endsWith('total'))
      formats.push({ row: 0, col: j + 1, rows: values.length, bold: true });
  });
  return { title: 'Profit and loss', table: false, values, formats };
}

/** The balance sheet at each month's end. */
export function balanceTab(data: AccountsExport): Tab {
  const all = balanceSheets(data.months);
  const shown = data.months
    .map((m, i) => ({ m, b: all[i] }))
    .filter(
      (x): x is { m: AccountsMonth; b: BalanceSheet } =>
        x.b !== undefined && x.m.month >= data.shownFrom,
    );
  const rows: [string, (b: BalanceSheet) => SheetValue, ('bold' | 'head' | 'diff')?][] = [
    ['What the outlet has', () => '', 'head'],
    ['Cash in the drawers (last day close)', (b) => rupees(b.cash)],
    ['Bank balance *', (b) => maybe(b.bank)],
    ['Customers owe (dues)', (b) => rupees(b.customerDues)],
    ['Stock at cost', (b) => rupees(b.stock)],
    ['Fixed assets at cost *', (b) => rupees(b.fixedAssets)],
    ['Other assets *', (b) => maybe(b.otherAssets)],
    ['Total it has', (b) => rupees(b.totalAssets), 'bold'],
    ['', () => ''],
    ['What the outlet owes', () => '', 'head'],
    ['Suppliers not paid yet *', (b) => maybe(b.supplierDues)],
    ['Customer advances held', (b) => rupees(b.advancesHeld)],
    ['Loans *', (b) => maybe(b.loans)],
    ['Other money owed *', (b) => maybe(b.otherLiabilities)],
    ['Total it owes', (b) => rupees(b.totalLiabilities), 'bold'],
    ['', () => ''],
    ['Owner’s capital', () => '', 'head'],
    ['Capital put in *', (b) => maybe(b.capital)],
    ['Add: profit to date', (b) => rupees(b.profitToDate)],
    ['Less: owner drawings to date', (b) => rupees(b.drawingsToDate)],
    ['Total capital', (b) => rupees(b.totalCapital), 'bold'],
    ['', () => ''],
    ['Has, less owes, less capital (₹0 when complete)', (b) => rupees(b.difference), 'diff'],
  ];
  const formats: CellFormat[] = [{ row: 0, col: 0, cols: shown.length + 1, bold: true }];
  const values: SheetValue[][] = [
    [
      'Balance sheet at month end',
      ...shown.map((x) =>
        x.m.monthEnd === data.today ? `${dayLabel(x.m.monthEnd)} (today)` : dayLabel(x.m.monthEnd),
      ),
    ],
  ];
  rows.forEach(([label, f, style], i) => {
    values.push([asText(label), ...shown.map((x) => (style === 'head' ? '' : f(x.b)))]);
    if (style === 'bold' || style === 'head') {
      formats.push({ row: i + 1, col: 0, cols: shown.length + 1, bold: true });
    }
    if (style === 'diff') {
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

export function accountsTabs(data: AccountsExport, now: Date): Tab[] {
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
  return [
    {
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
          'Counter rewrites its tabs every hour, so changes made in them are lost. Add your own tabs for notes; Counter leaves them alone.',
        ],
        [''],
        ['A bookkeeping record, not an audited balance sheet.'],
      ],
      formats: [{ row: 0, col: 0, bold: true }],
    },
    profitTab(data),
    balanceTab(data),
    {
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
        ...shown.map((m) => {
          const r = profitAndLoss(m);
          return [
            monthLabel(m.month),
            rupees(r.openingStock),
            rupees(r.purchases),
            rupees(r.fromStore),
            rupees(r.sentOut),
            rupees(r.closingStock),
            rupees(r.costOfGoods),
          ];
        }),
      ],
    },
    {
      title: 'Daily sales',
      table: true,
      values: [
        [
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
        ...data.days.map((d) => [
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
          rupees(d.billsPaise - d.gstPaise),
        ]),
      ],
    },
    {
      title: 'Purchases',
      table: true,
      values: [
        ['Day', 'Supplier', 'Invoice', 'Amount', 'Note'],
        ...data.purchases.map((p) => [
          p.day,
          asText(p.vendor),
          asText(p.invoice),
          rupees(p.amountPaise),
          asText(p.note),
        ]),
      ],
    },
    {
      title: 'Expenses',
      table: true,
      values: [
        ['Day', 'Category', 'Amount', 'Paid by', 'Paid to', 'Note'],
        ...data.expenses.map((e) => [
          e.day,
          asText(e.category),
          rupees(e.amountPaise),
          e.paidVia === 'upi' ? 'UPI' : e.paidVia.charAt(0).toUpperCase() + e.paidVia.slice(1),
          asText(e.vendor),
          asText(e.note),
        ]),
      ],
    },
    {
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
    },
    {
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
    },
  ];
}
