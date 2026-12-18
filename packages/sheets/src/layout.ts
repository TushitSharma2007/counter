// What Counter writes into an outlet's Google Sheet. Tables (Daily sales, Items, Categories,
// Stock, Expenses) have a header row and a row each; the Cash tab, one per month, is laid out like
// the café's own Excel (10 NO. FINAL OUTLET.xlsx): a block per day close, side by side, with the
// notes counted at opening and closing, then POS (PET) against actual (ATC) for cash, UPI and card.
import { z } from 'zod';
import type { CellFormat, SheetValue, Tab } from './client.ts';

const Paise = z.number();
const NoteCount = z.record(z.string(), z.number()).nullable();

export const OutletExport = z.object({
  orgName: z.string(),
  outletName: z.string(),
  outletCode: z.string(),
  from: z.string(),
  to: z.string(),
  days: z.array(
    z.object({
      day: z.string(),
      bills: z.number(),
      salesPaise: Paise,
      cashPaise: Paise,
      upiPaise: Paise,
      cardPaise: Paise,
      onlinePaise: Paise.default(0),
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
      item: z.string(),
      size: z.string().nullable(),
      qty: z.number(),
      netPaise: Paise,
    }),
  ),
  categories: z.array(
    z.object({
      day: z.string(),
      category: z.string(),
      bills: z.number(),
      qty: z.number(),
      netPaise: Paise,
    }),
  ),
  closes: z.array(
    z.object({
      day: z.string(),
      counter: z.string(),
      openedBy: z.string(),
      closedBy: z.string().nullable(),
      closedAt: z.string().nullable(),
      openingPaise: Paise,
      openingCount: NoteCount,
      closingCount: NoteCount,
      expectedPaise: Paise,
      countedPaise: Paise.nullable(),
      expectedUpiPaise: Paise,
      countedUpiPaise: Paise.nullable(),
      expectedCardPaise: Paise,
      countedCardPaise: Paise.nullable(),
    }),
  ),
  stock: z.array(
    z.object({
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
      category: z.string(),
      amountPaise: Paise,
      paidVia: z.string(),
      vendor: z.string().nullable(),
      note: z.string().nullable(),
    }),
  ),
  /** Cup closing: one row per day per cup. */
  cups: z
    .array(
      z.object({
        day: z.string(),
        cup: z.string(),
        lastNight: z.number(),
        fromStore: z.number(),
        openingExpected: z.number().nullable(),
        openingCounted: z.number().nullable(),
        sold: z.number(),
        wasted: z.number(),
        closingExpected: z.number().nullable(),
        closingCounted: z.number().nullable(),
      }),
    )
    .default([]),
  /** Cup days before the sheet's range, only to carry the sealed cups (SRC) forward. */
  cupsEarlier: z
    .array(
      z.object({
        day: z.string(),
        cup: z.string(),
        lastNight: z.number(),
        fromStore: z.number(),
        sold: z.number(),
        wasted: z.number(),
        closingExpected: z.number().nullable(),
        closingCounted: z.number().nullable(),
      }),
    )
    .default([]),
  /** Opening on time: one row per business day with a drawer. */
  timings: z
    .array(
      z.object({
        day: z.string(),
        shouldOpenAt: z.string().nullable(),
        openedAt: z.string(),
        openedBy: z.string(),
        lateMinutes: z.number().nullable(),
        shouldCloseAt: z.string().nullable(),
        closedAt: z.string().nullable(),
        closedBy: z.string().nullable(),
        closeMinutes: z.number().nullable(),
      }),
    )
    .default([]),
  /** Bills and sales per staff member per day (who billed them). */
  staff: z
    .array(
      z.object({
        day: z.string(),
        name: z.string(),
        bills: z.number(),
        salesPaise: z.coerce.number(),
      }),
    )
    .default([]),
  /** Weekly sales target: one row per business day. */
  targets: z
    .array(
      z.object({
        day: z.string(),
        weekStart: z.string(),
        weekTargetPaise: Paise.nullable(),
        dayTargetPaise: Paise.nullable(),
        salesPaise: Paise,
        weekSalesPaise: Paise,
      }),
    )
    .default([]),
});
export type OutletExport = z.infer<typeof OutletExport>;
type Close = OutletExport['closes'][number];

export const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;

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

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-08" -> "Cash Dec 2026". */
export const cashTitle = (day: string) =>
  `Cash ${MONTHS[Number(day.slice(5, 7)) - 1] ?? ''} ${day.slice(0, 4)}`;
/** "2026-12-08" -> "08-12-2026", as the café writes dates. */
const ddmmyyyy = (day: string) => `${day.slice(8, 10)}-${day.slice(5, 7)}-${day.slice(0, 4)}`;

const time = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** The tables, in the order they sit after the Cash tabs. */
export const TABLE_TITLES = [
  'Daily sales',
  'Items',
  'Categories',
  'Stock',
  'Cups',
  'Timings',
  'Target',
  'Expenses',
] as const;

/** Months the export covers, newest first: ["2026-12", "2026-11"]. */
export function monthsCovered(from: string, to: string): string[] {
  const out: string[] = [];
  let y = Number(to.slice(0, 4));
  let m = Number(to.slice(5, 7));
  const stop = from.slice(0, 7);
  for (let i = 0; i < 24; i++) {
    const key = `${String(y)}-${String(m).padStart(2, '0')}`;
    out.push(key);
    if (key <= stop) break;
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

const BLOCK = 8; // 7 columns and a gap, like the Excel

/** One month of day closes, a block each, oldest on the left. */
export function cashTab(month: string, closes: Close[]): Tab {
  const title = cashTitle(`${month}-01`);
  const mine = closes.filter((c) => c.day.startsWith(month));
  if (mine.length === 0) {
    return { title, table: false, values: [['No day closes this month yet.']] };
  }
  const rows: SheetValue[][] = Array.from({ length: 20 }, () => []);
  const formats: CellFormat[] = [];
  const perDay = new Map<string, number>();
  for (const c of mine) perDay.set(c.day, (perDay.get(c.day) ?? 0) + 1);

  mine.forEach((c, b) => {
    const x = b * BLOCK;
    const put = (r: number, col: number, v: SheetValue) => {
      const row = rows[r];
      if (!row) return;
      while (row.length < x + col) row.push(empty);
      row[x + col] = v;
    };
    const closed = c.closedAt !== null && c.countedPaise !== null;
    put(0, 0, (perDay.get(c.day) ?? 1) > 1 ? `${ddmmyyyy(c.day)} · ${c.counter}` : ddmmyyyy(c.day));
    put(1, 0, 'OPENING');
    put(1, 4, closed ? 'CLOSING' : 'CLOSING (still open)');
    put(2, 0, 'CASH');
    put(2, 1, 'COUNT');
    put(2, 2, 'VALUE');
    put(2, 4, 'CASH');
    put(2, 5, 'COUNT');
    put(2, 6, 'VALUE');
    NOTES.forEach((note, i) => {
      put(3 + i, 0, note);
      put(3 + i, 4, note);
      const open = c.openingCount?.[String(note)];
      if (c.openingCount) {
        put(3 + i, 1, open ?? 0);
        put(3 + i, 2, (open ?? 0) * note);
      }
      const shut = c.closingCount?.[String(note)];
      if (c.closingCount) {
        put(3 + i, 5, shut ?? 0);
        put(3 + i, 6, (shut ?? 0) * note);
      }
    });
    put(12, 0, 'TOTAL');
    put(12, 2, rupees(c.openingPaise));
    put(12, 4, 'TOTAL');
    if (closed) put(12, 6, rupees(c.countedPaise ?? 0));

    // PET: what the POS says the drawer took; ATC: what was actually there.
    put(14, 1, 'PET');
    put(14, 2, 'ATC');
    put(14, 3, 'DIFF');
    const lines: [string, number, number | null][] = [
      [
        'CASH',
        c.expectedPaise - c.openingPaise,
        closed ? (c.countedPaise ?? 0) - c.openingPaise : null,
      ],
      ['UPI', c.expectedUpiPaise, c.countedUpiPaise],
      ['CARD', c.expectedCardPaise, c.countedCardPaise],
    ];
    let pet = 0;
    let atc = 0;
    let diff = 0;
    lines.forEach(([label, p, a], i) => {
      put(15 + i, 0, label);
      put(15 + i, 1, rupees(p));
      pet += p;
      if (a !== null) {
        put(15 + i, 2, rupees(a));
        put(15 + i, 3, rupees(a - p));
        atc += a;
        diff += a - p;
        if (a !== p) formats.push({ row: 15 + i, col: x + 3, red: true });
      }
    });
    put(19, 0, 'FINAL');
    put(19, 1, rupees(pet));
    if (closed) {
      put(19, 2, rupees(atc));
      put(19, 3, rupees(diff));
    }
    formats.push(
      { row: 0, col: x, rows: 3, cols: 7, bold: true },
      { row: 12, col: x, cols: 7, bold: true },
      { row: 14, col: x, cols: 4, bold: true },
      { row: 19, col: x, cols: 4, bold: true },
      { row: 19, col: x + 3, highlight: true, ...(closed && diff !== 0 ? { red: true } : {}) },
    );
  });
  return { title, table: false, values: rows, formats };
}

/** Every tab for one outlet's sheet, in order: About, Cash (newest month first), the tables. */
const whole = (n: number) => Math.round(n);
const diff = (counted: number | null, expected: number | null) =>
  counted === null || expected === null ? null : counted - whole(expected);

/** When the open cups at the counter (TOC) fall to this, open sealed ones (SRC)… */
export const CUP_REFILL_AT = 24;
/** …to bring the counter back to this many. */
export const CUP_REFILL_TO = 50;

type CupDay = Pick<
  OutletExport['cups'][number],
  | 'day'
  | 'cup'
  | 'lastNight'
  | 'fromStore'
  | 'sold'
  | 'wasted'
  | 'closingExpected'
  | 'closingCounted'
>;

/**
 * Sealed cups (SRC) and open cups at the counter (TOC) at each day's close, per cup. What comes
 * from the store is sealed; the rest of the stock is open. When TOC is 24 or fewer, cups are
 * opened from SRC to bring it to 50 (never more than SRC holds), and the next day starts with
 * what is left sealed. Days must cover each cup from its first day, in any order.
 */
export function cupRefill(days: CupDay[]): Map<string, { src: number; toc: number; open: number }> {
  const out = new Map<string, { src: number; toc: number; open: number }>();
  const sealed = new Map<string, number>();
  const sorted = [...days].sort((a, b) => a.day.localeCompare(b.day) || a.cup.localeCompare(b.cup));
  for (const d of sorted) {
    const total = Math.max(
      whole(d.closingCounted ?? d.closingExpected ?? d.lastNight + d.fromStore - d.sold - d.wasted),
      0,
    );
    const src = Math.min((sealed.get(d.cup) ?? 0) + Math.max(whole(d.fromStore), 0), total);
    const toc = total - src;
    const open = toc <= CUP_REFILL_AT ? Math.min(CUP_REFILL_TO - toc, src) : 0;
    sealed.set(d.cup, src - open);
    out.set(`${d.day}|${d.cup}`, { src, toc, open });
  }
  return out;
}

/** A1-style column letter for a 1-based column number (up to Z). */
const col = (n: number) => String.fromCharCode(64 + n);

/**
 * Cup closing, the café's old sheet made plain: last night, from the store, the opening count
 * against what was expected, sold, wasted, and the closing count against what was expected.
 * A cup short is red. Then the refill: sealed (SRC) and open (TOC) at close, and a formula that
 * says how many to open from SRC when TOC is 24 or fewer, to bring it to 50.
 */
export function cupsTab(
  rows: OutletExport['cups'],
  earlier: OutletExport['cupsEarlier'] = [],
): Tab {
  const refill = cupRefill([...earlier, ...rows]);
  const formats: NonNullable<Tab['formats']> = [];
  const values: (string | number)[][] = [
    [
      'Day',
      'Cup',
      'Last night',
      'From the store',
      'Should be at opening',
      'Counted at opening',
      'Opening difference',
      'Sold',
      'Wasted',
      'Should be at closing',
      'Counted at closing',
      'Closing difference',
      'SRC (sealed)',
      'TOC (open)',
      'Open from SRC',
      'TOC after opening',
      'SRC left',
    ],
  ];
  // Columns M, N, O: SRC, TOC, Open from SRC.
  const [SRC, TOC, OPEN] = [col(13), col(14), col(15)];
  rows.forEach((r, i) => {
    const open = diff(r.openingCounted, r.openingExpected);
    const close = diff(r.closingCounted, r.closingExpected);
    if (open !== null && open < 0) formats.push({ row: i + 1, col: 6, red: true });
    if (close !== null && close < 0) formats.push({ row: i + 1, col: 11, red: true });
    const cups = refill.get(`${r.day}|${r.cup}`);
    const n = String(i + 2);
    values.push([
      r.day,
      asText(r.cup),
      whole(r.lastNight),
      whole(r.fromStore),
      r.openingExpected === null ? empty : whole(r.openingExpected),
      r.openingCounted ?? empty,
      open ?? empty,
      whole(r.sold),
      whole(r.wasted),
      r.closingExpected === null ? empty : whole(r.closingExpected),
      r.closingCounted ?? empty,
      close ?? empty,
      cups?.src ?? empty,
      cups?.toc ?? empty,
      cups
        ? `=IF(${TOC}${n}<=${String(CUP_REFILL_AT)},MIN(${String(CUP_REFILL_TO)}-${TOC}${n},${SRC}${n}),0)`
        : empty,
      cups ? `=${TOC}${n}+${OPEN}${n}` : empty,
      cups ? `=${SRC}${n}-${OPEN}${n}` : empty,
    ]);
  });
  return { title: 'Cups', table: true, values, formats };
}

const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const clockText = (at: string | null) => (at ? clock.format(new Date(at)) : empty);

/** When each day opened and closed, against the outlet's set times. */
export function timingsTab(rows: OutletExport['timings']): Tab {
  const formats: NonNullable<Tab['formats']> = [];
  const values: (string | number)[][] = [
    [
      'Day',
      'Should open',
      'Opened',
      'Opened by',
      'Minutes late',
      'Should close',
      'Closed',
      'Closed by',
      'Closed early (-) or late (+)',
    ],
  ];
  rows.forEach((r, i) => {
    if (r.lateMinutes !== null && r.lateMinutes > 0)
      formats.push({ row: i + 1, col: 4, red: true });
    if (r.closeMinutes !== null && r.closeMinutes < 0)
      formats.push({ row: i + 1, col: 8, red: true });
    values.push([
      r.day,
      clockText(r.shouldOpenAt),
      clockText(r.openedAt),
      asText(r.openedBy),
      r.lateMinutes ?? empty,
      clockText(r.shouldCloseAt),
      r.closedAt ? clockText(r.closedAt) : 'Still open',
      asText(r.closedBy),
      r.closeMinutes ?? empty,
    ]);
  });
  return { title: 'Timings', table: true, values, formats };
}

/** Each day against a seventh of the week's target, and the week so far against all of it. */
export function targetTab(rows: OutletExport['targets']): Tab {
  const formats: NonNullable<Tab['formats']> = [];
  const pct = (sales: number, target: number | null) =>
    target && target > 0 ? Math.floor((sales / target) * 100) : null;
  const values: (string | number)[][] = [
    [
      'Day',
      'Week from',
      'Week target',
      'Day target',
      'Sales',
      '% of day target',
      'Week so far',
      '% of week target',
    ],
  ];
  // Days before any target was set say nothing.
  rows
    .filter((r) => r.weekTargetPaise !== null)
    .forEach((r, i) => {
      const day = pct(r.salesPaise, r.dayTargetPaise);
      if (day !== null && day < 100) formats.push({ row: i + 1, col: 5, red: true });
      values.push([
        r.day,
        r.weekStart,
        rupees(r.weekTargetPaise ?? 0),
        rupees(r.dayTargetPaise ?? 0),
        rupees(r.salesPaise),
        day ?? empty,
        rupees(r.weekSalesPaise),
        pct(r.weekSalesPaise, r.weekTargetPaise) ?? empty,
      ]);
    });
  return { title: 'Target', table: true, values, formats };
}

export function outletTabs(data: OutletExport, now: Date): Tab[] {
  const months = monthsCovered(data.from, data.to);
  return [
    {
      title: 'About',
      table: false,
      values: [
        [asText(`${data.orgName} · ${data.outletName}`)],
        [`Updated by Counter on ${time.format(now)}`],
        [`Business days ${ddmmyyyy(data.from)} to ${ddmmyyyy(data.to)}. Stock is as it is now.`],
        [
          'Counter rewrites its tabs (About, Cash, Daily sales, Items, Categories, Stock, Cups, Timings, Target, Expenses, Staff, Attendance) every hour, so changes made in them are lost. Add your own tabs for notes and formulas; Counter leaves them alone. Cash tabs of months gone by stay as they were.',
        ],
      ],
      formats: [{ row: 0, col: 0, bold: true }],
    },
    ...months.map((m) => cashTab(m, data.closes)),
    {
      title: 'Daily sales',
      table: true,
      values: [
        [
          'Business day',
          'Bills',
          'Sales',
          'Cash',
          'UPI',
          'Card',
          'Zomato and Swiggy',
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
          d.bills,
          rupees(d.salesPaise),
          rupees(d.cashPaise),
          rupees(d.upiPaise),
          rupees(d.cardPaise),
          rupees(d.onlinePaise),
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
      table: true,
      values: [
        ['Business day', 'Item', 'Size', 'Qty', 'Sales'],
        ...data.items.map((i) => [
          i.day,
          asText(i.item),
          asText(i.size),
          i.qty,
          rupees(i.netPaise),
        ]),
      ],
    },
    {
      title: 'Categories',
      table: true,
      values: [
        ['Business day', 'Category', 'Bills', 'Items sold', 'Sales'],
        ...data.categories.map((c) => [
          c.day,
          asText(c.category),
          c.bills,
          c.qty,
          rupees(c.netPaise),
        ]),
      ],
    },
    {
      title: 'Stock',
      table: true,
      values: [
        ['Material', 'Unit', 'In stock', 'Warn at', 'Value at cost', 'Running low'],
        ...data.stock.map((s) => [
          asText(s.material),
          BIG[s.unit]?.label ?? s.unit,
          big(s.qty, s.unit),
          s.lowAt > 0 ? big(s.lowAt, s.unit) : empty,
          rupees(Math.max(0, s.valuePaise)),
          s.isLow ? 'Yes' : empty,
        ]),
      ],
      formats: data.stock.flatMap((s, i) => (s.isLow ? [{ row: i + 1, col: 5, red: true }] : [])),
    },
    cupsTab(data.cups, data.cupsEarlier),
    timingsTab(data.timings),
    targetTab(data.targets),
    {
      title: 'Expenses',
      table: true,
      values: [
        ['Day', 'Category', 'Amount', 'Paid by', 'Vendor', 'Note'],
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
  ];
}
