// What Counter writes into a café's Google Sheet: one tab per table, a header row, then rows.
// Amounts in rupees, days as YYYY-MM-DD (Sheets reads them as dates), stock in kg, L or pcs.
import { z } from 'zod';
import type { SheetValue, Tab } from './client.ts';

const Paise = z.number();
export const SheetExport = z.object({
  orgName: z.string(),
  from: z.string(),
  to: z.string(),
  days: z.array(
    z.object({
      day: z.string(),
      outlet: z.string(),
      bills: z.number(),
      salesPaise: Paise,
      cashPaise: Paise,
      upiPaise: Paise,
      cardPaise: Paise,
      duePaise: Paise,
      advancePaise: Paise,
      duesReceivedPaise: Paise,
      discountPaise: Paise,
      taxPaise: Paise,
      voids: z.number(),
      voidPaise: Paise,
      expensesPaise: Paise,
    }),
  ),
  items: z.array(
    z.object({
      day: z.string(),
      outlet: z.string(),
      item: z.string(),
      size: z.string().nullable(),
      qty: z.number(),
      netPaise: Paise,
    }),
  ),
  closes: z.array(
    z.object({
      day: z.string(),
      outlet: z.string(),
      counter: z.string(),
      openedBy: z.string(),
      closedBy: z.string().nullable(),
      closedAt: z.string().nullable(),
      openingPaise: Paise,
      expectedPaise: Paise.nullable(),
      countedPaise: Paise.nullable(),
      upiCountedPaise: Paise.nullable(),
      cardCountedPaise: Paise.nullable(),
    }),
  ),
  stock: z.array(
    z.object({
      outlet: z.string(),
      material: z.string(),
      unit: z.string(),
      qty: z.number(),
      lowAt: z.number(),
      valuePaise: Paise,
      isLow: z.boolean(),
    }),
  ),
  expenses: z.array(
    z.object({
      day: z.string(),
      outlet: z.string().nullable(),
      category: z.string(),
      amountPaise: Paise,
      paidVia: z.string(),
      vendor: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
});
export type SheetExport = z.infer<typeof SheetExport>;

/** The tabs Counter owns in the sheet; everything else in it is the café's own. */
export const TAB_TITLES = ['About', 'Daily', 'Items', 'Day close', 'Stock', 'Expenses'] as const;

const rupees = (paise: number) => Math.round(paise) / 100;
const empty = '';

/**
 * Text as the café typed it. Values are written as if typed, so a name starting with = + - or @
 * would become a formula; a leading apostrophe keeps it text.
 */
export function asText(value: string | null | undefined): string {
  if (!value) return empty;
  return /^[=+\-@]/.test(value) ? `'${value}` : value;
}

const BIG: Record<string, { label: string; factor: number }> = {
  g: { label: 'kg', factor: 1000 },
  ml: { label: 'L', factor: 1000 },
  pc: { label: 'pcs', factor: 1 },
};
const big = (qty: number, unit: string) => qty / (BIG[unit]?.factor ?? 1);

const time = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

export function sheetTabs(data: SheetExport, now: Date): Tab[] {
  const money = (p: number | null): SheetValue => (p === null ? empty : rupees(p));
  return [
    {
      title: 'About',
      values: [
        [asText(data.orgName)],
        [`Updated by Counter on ${time.format(now)}`],
        [`Covers business days ${data.from} to ${data.to}. Stock is as it is now.`],
        [
          'Counter rewrites the tabs Daily, Items, Day close, Stock and Expenses every hour. Add your own tabs for notes and formulas; Counter leaves them alone.',
        ],
      ],
    },
    {
      title: 'Daily',
      values: [
        [
          'Business day',
          'Outlet',
          'Bills',
          'Sales',
          'Cash',
          'UPI',
          'Card',
          'On due',
          'From advances',
          'Dues received',
          'Discounts',
          'GST',
          'Voids',
          'Voided amount',
          'Expenses',
        ],
        ...data.days.map((d) => [
          d.day,
          asText(d.outlet),
          d.bills,
          rupees(d.salesPaise),
          rupees(d.cashPaise),
          rupees(d.upiPaise),
          rupees(d.cardPaise),
          rupees(d.duePaise),
          rupees(d.advancePaise),
          rupees(d.duesReceivedPaise),
          rupees(d.discountPaise),
          rupees(d.taxPaise),
          d.voids,
          rupees(d.voidPaise),
          rupees(d.expensesPaise),
        ]),
      ],
    },
    {
      title: 'Items',
      values: [
        ['Business day', 'Outlet', 'Item', 'Size', 'Qty', 'Sales'],
        ...data.items.map((i) => [
          i.day,
          asText(i.outlet),
          asText(i.item),
          asText(i.size),
          i.qty,
          rupees(i.netPaise),
        ]),
      ],
    },
    {
      title: 'Day close',
      values: [
        [
          'Business day',
          'Outlet',
          'Counter',
          'Opened by',
          'Opening cash',
          'Expected cash',
          'Counted cash',
          'Short (-) / over',
          'UPI counted',
          'Card counted',
          'Closed by',
          'Closed at',
        ],
        ...data.closes.map((c) => [
          c.day,
          asText(c.outlet),
          asText(c.counter),
          asText(c.openedBy),
          rupees(c.openingPaise),
          money(c.expectedPaise),
          money(c.countedPaise),
          c.countedPaise === null || c.expectedPaise === null
            ? empty
            : rupees(c.countedPaise - c.expectedPaise),
          money(c.upiCountedPaise),
          money(c.cardCountedPaise),
          c.closedBy ? asText(c.closedBy) : 'Still open',
          c.closedAt ? clock.format(new Date(c.closedAt)) : empty,
        ]),
      ],
    },
    {
      title: 'Stock',
      values: [
        ['Outlet', 'Material', 'Unit', 'In stock', 'Warn at', 'Value at cost', 'Running low'],
        ...data.stock.map((s) => [
          asText(s.outlet),
          asText(s.material),
          BIG[s.unit]?.label ?? s.unit,
          big(s.qty, s.unit),
          s.lowAt > 0 ? big(s.lowAt, s.unit) : empty,
          rupees(Math.max(0, s.valuePaise)),
          s.isLow ? 'Yes' : empty,
        ]),
      ],
    },
    {
      title: 'Expenses',
      values: [
        ['Day', 'Outlet', 'Category', 'Amount', 'Paid by', 'Vendor', 'Note'],
        ...data.expenses.map((e) => [
          e.day,
          asText(e.outlet ?? 'All outlets'),
          asText(e.category),
          rupees(e.amountPaise),
          e.paidVia === 'upi' ? 'UPI' : e.paidVia.charAt(0).toUpperCase() + e.paidVia.slice(1),
          asText(e.vendor),
          asText(e.note),
        ]),
      ],
    },
  ];
}
