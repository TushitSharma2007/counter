// What Counter writes into an outlet's Google Sheet. Tables (Daily sales, Items, Categories,
// Stock, Expenses) have a header row and a row each; the Cash tab, one per month, is laid out like
// the café's own Excel (10 NO. FINAL OUTLET.xlsx): a block per day close, side by side, with the
// notes counted at opening and closing, then POS (PET) against actual (ATC) for cash, UPI and card.
import { z } from 'zod';
import type { CellFormat, SheetValue, Tab } from './client.ts';
import { colName, dayTableTab, type DayTable, type Patch } from './keep.ts';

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
        /** The owner set this day's own target (else it is a seventh of the week's). */
        dayTargetSet: z.boolean().default(false),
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
const BLOCK_ROWS = 20;
/** Row 22 says how the tab works; Counter also reads it to know the tab has formulas. */
export const CASH_NOTE =
  'Counter rewrites only the last 2 days here. Older days keep what you type, and their totals and differences are formulas.';

/** A block's title: "08-12-2026", or "08-12-2026 · T2" when a day has more than one drawer. */
const blockTitle = (c: Close, many: boolean) =>
  many ? `${ddmmyyyy(c.day)} · ${c.counter}` : ddmmyyyy(c.day);

/** One day close as the café's Excel lays it out, with formulas for every worked-out cell. */
function cashBlock(
  c: Close,
  title: string,
  x: number,
): { values: SheetValue[][]; formats: CellFormat[] } {
  const rows: SheetValue[][] = Array.from({ length: BLOCK_ROWS }, () =>
    Array<SheetValue>(7).fill(empty),
  );
  const formats: CellFormat[] = [];
  const put = (r: number, col: number, v: SheetValue) => {
    const row = rows[r];
    if (row) row[col] = v;
  };
  const L = (col: number) => colName(x + col);
  const closed = c.closedAt !== null && c.countedPaise !== null;
  // The title stays text (a leading apostrophe), so Google never reads it as a date.
  put(0, 0, `'${title}`);
  put(1, 0, 'OPENING');
  put(1, 4, closed ? 'CLOSING' : 'CLOSING (still open)');
  put(2, 0, 'CASH');
  put(2, 1, 'COUNT');
  put(2, 2, 'VALUE');
  put(2, 4, 'CASH');
  put(2, 5, 'COUNT');
  put(2, 6, 'VALUE');
  const counted = (count: Record<string, number> | null | undefined) =>
    count ? NOTES.reduce((s, n) => s + (count[String(n)] ?? 0) * n * 100, 0) : null;
  NOTES.forEach((note, i) => {
    const n = String(4 + i);
    put(3 + i, 0, note);
    put(3 + i, 4, note);
    if (c.openingCount) {
      put(3 + i, 1, c.openingCount[String(note)] ?? 0);
      put(3 + i, 2, `=${L(0)}${n}*${L(1)}${n}`);
    }
    if (c.closingCount) {
      put(3 + i, 5, c.closingCount[String(note)] ?? 0);
      put(3 + i, 6, `=${L(4)}${n}*${L(5)}${n}`);
    }
  });
  put(12, 0, 'TOTAL');
  put(12, 4, 'TOTAL');
  // A total is the sum of its notes when the notes add up to it; otherwise the drawer's figure.
  put(
    12,
    2,
    counted(c.openingCount) === c.openingPaise
      ? `=SUM(${L(2)}4:${L(2)}12)`
      : rupees(c.openingPaise),
  );
  if (closed) {
    put(
      12,
      6,
      counted(c.closingCount) === c.countedPaise
        ? `=SUM(${L(6)}4:${L(6)}12)`
        : rupees(c.countedPaise ?? 0),
    );
  }

  // PET: what the POS says the drawer took; ATC: what was actually there.
  put(14, 1, 'PET');
  put(14, 2, 'ATC');
  put(14, 3, 'DIFF');
  const lines: [string, number, number | null, string | null][] = [
    // Cash actually taken: the closing count less the opening count.
    [
      'CASH',
      c.expectedPaise - c.openingPaise,
      closed ? (c.countedPaise ?? 0) - c.openingPaise : null,
      `=${L(6)}13-${L(2)}13`,
    ],
    ['UPI', c.expectedUpiPaise, c.countedUpiPaise, null],
    ['CARD', c.expectedCardPaise, c.countedCardPaise, null],
  ];
  let diff = 0;
  lines.forEach(([label, pet, atc, formula], i) => {
    const n = String(16 + i);
    put(15 + i, 0, label);
    put(15 + i, 1, rupees(pet));
    if (atc !== null) {
      put(15 + i, 2, formula ?? rupees(atc));
      put(15 + i, 3, `=${L(2)}${n}-${L(1)}${n}`);
      diff += atc - pet;
      if (atc !== pet) formats.push({ row: 15 + i, col: x + 3, red: true });
    }
  });
  put(19, 0, 'FINAL');
  put(19, 1, `=SUM(${L(1)}16:${L(1)}18)`);
  if (closed) {
    put(19, 2, `=SUM(${L(2)}16:${L(2)}18)`);
    put(19, 3, `=SUM(${L(3)}16:${L(3)}18)`);
  }
  formats.push(
    { row: 0, col: x, rows: 3, cols: 7, bold: true },
    { row: 12, col: x, cols: 7, bold: true },
    { row: 14, col: x, cols: 4, bold: true },
    { row: 19, col: x, cols: 4, bold: true },
    { row: 19, col: x + 3, highlight: true, ...(closed && diff !== 0 ? { red: true } : {}) },
  );
  return { values: rows, formats };
}

/** The month's day closes, oldest first, each with its block title. */
function monthCloses(month: string, closes: Close[]): { c: Close; title: string }[] {
  const mine = closes.filter((c) => c.day.startsWith(month));
  const perDay = new Map<string, number>();
  for (const c of mine) perDay.set(c.day, (perDay.get(c.day) ?? 0) + 1);
  return mine.map((c) => ({ c, title: blockTitle(c, (perDay.get(c.day) ?? 1) > 1) }));
}

/** One month of day closes, a block each, oldest on the left. */
export function cashTab(month: string, closes: Close[]): Tab {
  const title = cashTitle(`${month}-01`);
  const mine = monthCloses(month, closes);
  if (mine.length === 0) {
    return { title, table: false, values: [['No day closes this month yet.']] };
  }
  const rows: SheetValue[][] = Array.from({ length: BLOCK_ROWS }, () => []);
  const formats: CellFormat[] = [];
  mine.forEach(({ c, title: t }, b) => {
    const block = cashBlock(c, t, b * BLOCK);
    block.values.forEach((r, i) => {
      const row = rows[i];
      if (!row) return;
      while (row.length < b * BLOCK) row.push(empty);
      row.push(...r);
    });
    formats.push(...block.formats);
  });
  rows.push([], [CASH_NOTE]);
  return { title, table: false, values: rows, formats };
}

/**
 * What to change in a Cash tab that already has formulas. `head` is rows 1 and 2 as the sheet
 * shows them (block titles, and whether a block was still open). A block keeps the café's changes
 * once its day is before `from` and it was closed; others are rewritten, and new ones go on the
 * right. Null: write the whole tab.
 */
export function planCash(
  month: string,
  closes: Close[],
  head: unknown[][],
  note: unknown,
  from: string,
): Patch | null {
  if (note !== CASH_NOTE) return null;
  const titles = head[0] ?? [];
  const states = head[1] ?? [];
  const at = new Map<string, number>();
  let blocks = 0;
  for (let b = 0; b * BLOCK < titles.length; b++) {
    const t = titles[b * BLOCK];
    if (typeof t === 'string' && t !== '') {
      at.set(t, b);
      blocks = b + 1;
    }
  }
  const patch: Patch = {
    title: cashTitle(`${month}-01`),
    rows: [],
    resets: [],
    formats: [],
    writes: [],
  };
  for (const { c, title } of monthCloses(month, closes)) {
    let b = at.get(title);
    if (b !== undefined) {
      const open = states[b * BLOCK + 4] === 'CLOSING (still open)';
      if (c.day < from && !open) continue;
    } else {
      b = blocks;
      blocks += 1;
    }
    const x = b * BLOCK;
    const block = cashBlock(c, title, x);
    patch.writes.push({ row: 0, col: x, values: block.values });
    patch.resets.push({ row: 0, col: x, rows: BLOCK_ROWS, cols: 7 });
    patch.formats.push(...block.formats);
  }
  return patch;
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

/**
 * Cup closing, the café's old sheet made plain: last night, from the store, the opening count
 * against what was expected, sold, wasted, and the closing count against what was expected.
 * A cup short is red. Then the refill: sealed (SRC) and open (TOC) at close, and a formula that
 * says how many to open from SRC when TOC is 24 or fewer, to bring it to 50. The differences are
 * formulas too, so a count typed in later works them out again.
 */
export function cupsTab(
  rows: OutletExport['cups'],
  earlier: OutletExport['cupsEarlier'] = [],
): DayTable {
  const refill = cupRefill([...earlier, ...rows]);
  return {
    title: 'Cups',
    header: [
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
    sums: [3, 7, 8],
    rows: rows.map((r) => {
      const open = diff(r.openingCounted, r.openingExpected);
      const close = diff(r.closingCounted, r.closingExpected);
      const red: number[] = [];
      if (open !== null && open < 0) red.push(6);
      if (close !== null && close < 0) red.push(11);
      const cups = refill.get(`${r.day}|${r.cup}`);
      return {
        day: r.day,
        red,
        cells: (row) => {
          const n = String(row);
          const less = (a: string, b: string) =>
            `=IF(OR(${a}${n}="",${b}${n}=""),"",${a}${n}-${b}${n})`;
          return [
            r.day,
            asText(r.cup),
            whole(r.lastNight),
            whole(r.fromStore),
            r.openingExpected === null ? empty : whole(r.openingExpected),
            r.openingCounted ?? empty,
            less('F', 'E'),
            whole(r.sold),
            whole(r.wasted),
            r.closingExpected === null ? empty : whole(r.closingExpected),
            r.closingCounted ?? empty,
            less('K', 'J'),
            cups?.src ?? empty,
            cups?.toc ?? empty,
            cups
              ? `=IF(N${n}<=${String(CUP_REFILL_AT)},MIN(${String(CUP_REFILL_TO)}-N${n},M${n}),0)`
              : empty,
            cups ? `=N${n}+O${n}` : empty,
            cups ? `=M${n}-O${n}` : empty,
          ];
        },
      };
    }),
  };
}

const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const clockText = (at: string | null) => (at ? clock.format(new Date(at)) : empty);

/** When each day opened and closed, against the outlet's set times. */
export function timingsTab(rows: OutletExport['timings']): DayTable {
  return {
    title: 'Timings',
    header: [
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
    sums: [4],
    rows: rows.map((r) => {
      const red: number[] = [];
      if (r.lateMinutes !== null && r.lateMinutes > 0) red.push(4);
      if (r.closeMinutes !== null && r.closeMinutes < 0) red.push(8);
      return {
        day: r.day,
        red,
        cells: () => [
          r.day,
          clockText(r.shouldOpenAt),
          clockText(r.openedAt),
          asText(r.openedBy),
          r.lateMinutes ?? empty,
          clockText(r.shouldCloseAt),
          r.closedAt ? clockText(r.closedAt) : 'Still open',
          asText(r.closedBy),
          r.closeMinutes ?? empty,
        ],
      };
    }),
  };
}

/** What the week should have sold by the end of this day: by Tuesday, three sevenths. */
const weekPace = (weekTargetPaise: number, day: string) =>
  Math.round((weekTargetPaise * (new Date(`${day}T00:00:00Z`).getUTCDay() + 1)) / 7);

/**
 * Each day against its target (the day's own, or a seventh of the week's), and the week so far
 * against the week's target and where it should be by that day. The differences and percentages
 * are formulas, so a target or sales figure typed in later works them out again.
 */
export function targetTab(rows: OutletExport['targets']): DayTable {
  return {
    title: 'Target',
    header: [
      'Day',
      'Week from',
      'Week target',
      'Day target',
      'Day target from',
      'Sales',
      'Above (+) or below (-) day target',
      '% of day target',
      'Week so far',
      'Week should be at',
      'Week ahead (+) or behind (-)',
      '% of week target',
    ],
    sums: [3, 5, 6],
    // Days with no target at all say nothing.
    rows: rows
      .filter((r) => r.dayTargetPaise !== null || r.weekTargetPaise !== null)
      .map((r) => {
        const red: number[] = [];
        if (r.dayTargetPaise !== null && r.salesPaise < r.dayTargetPaise) red.push(6, 7);
        const pace = r.weekTargetPaise === null ? null : weekPace(r.weekTargetPaise, r.day);
        if (pace !== null && r.weekSalesPaise < pace) red.push(10);
        return {
          day: r.day,
          red,
          cells: (row) => {
            const n = String(row);
            const pct = (a: string, b: string) =>
              `=IF(N(${b}${n})>0,FLOOR(${a}${n}/${b}${n}*100),"")`;
            const less = (a: string, b: string) => `=IF(${b}${n}="","",${a}${n}-${b}${n})`;
            return [
              r.day,
              r.weekStart,
              r.weekTargetPaise === null ? empty : rupees(r.weekTargetPaise),
              r.dayTargetPaise === null ? empty : rupees(r.dayTargetPaise),
              r.dayTargetSet ? 'Set for the day' : r.dayTargetPaise === null ? empty : 'Week ÷ 7',
              rupees(r.salesPaise),
              less('F', 'D'),
              pct('F', 'D'),
              rupees(r.weekSalesPaise),
              pace === null ? empty : rupees(pace),
              less('I', 'J'),
              pct('I', 'C'),
            ];
          },
        };
      }),
  };
}

/** One of a sheet's tabs: written whole, a kept table, or a Cash month. */
export type SheetPart =
  | { kind: 'whole'; tab: Tab }
  | { kind: 'kept'; table: DayTable }
  | { kind: 'cash'; month: string; closes: Close[]; tab: Tab };

/** Every tab for one outlet's sheet, in order: About, Cash (newest month first), the tables. */
export function outletSheet(data: OutletExport, now: Date): SheetPart[] {
  const months = monthsCovered(data.from, data.to);
  const money = (paise: number) => rupees(paise);
  const daily: DayTable = {
    title: 'Daily sales',
    header: [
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
    sums: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14],
    rows: data.days.map((d) => ({
      day: d.day,
      cells: () => [
        d.day,
        d.bills,
        money(d.salesPaise),
        money(d.cashPaise),
        money(d.upiPaise),
        money(d.cardPaise),
        money(d.onlinePaise),
        money(d.duePaise),
        money(d.advancePaise),
        money(d.duesReceivedPaise),
        money(d.discountPaise),
        money(d.taxPaise),
        d.voids,
        money(d.voidPaise),
        money(d.expensesPaise),
      ],
    })),
  };
  const items: DayTable = {
    title: 'Items',
    header: ['Business day', 'Item', 'Size', 'Qty', 'Sales'],
    sums: [3, 4],
    rows: data.items.map((i) => ({
      day: i.day,
      cells: () => [i.day, asText(i.item), asText(i.size), i.qty, money(i.netPaise)],
    })),
  };
  const categories: DayTable = {
    title: 'Categories',
    header: ['Business day', 'Category', 'Bills', 'Items sold', 'Sales'],
    sums: [3, 4],
    rows: data.categories.map((c) => ({
      day: c.day,
      cells: () => [c.day, asText(c.category), c.bills, c.qty, money(c.netPaise)],
    })),
  };
  const expenses: DayTable = {
    title: 'Expenses',
    header: ['Day', 'Category', 'Amount', 'Paid by', 'Vendor', 'Note'],
    sums: [2],
    rows: data.expenses.map((e) => ({
      day: e.day,
      cells: () => [
        e.day,
        asText(e.category),
        money(e.amountPaise),
        e.paidVia === 'upi' ? 'UPI' : e.paidVia.charAt(0).toUpperCase() + e.paidVia.slice(1),
        asText(e.vendor),
        asText(e.note),
      ],
    })),
  };
  return [
    {
      kind: 'whole',
      tab: {
        title: 'About',
        table: false,
        values: [
          [asText(`${data.orgName} · ${data.outletName}`)],
          [`Updated by Counter on ${time.format(now)}`],
          [`Business days ${ddmmyyyy(data.from)} to ${ddmmyyyy(data.to)}. Stock is as it is now.`],
          [
            'Each hour Counter rewrites only today and yesterday in the day-by-day tabs (Cash, Daily sales, Items, Categories, Cups, Timings, Target, Expenses, Attendance), and adds days that are missing. Older days keep what you type, and the totals and differences are formulas, so they follow your changes.',
          ],
          [
            'About, Stock and Staff are rewritten every hour. Add your own tabs for notes and formulas; Counter leaves them alone.',
          ],
        ],
        formats: [{ row: 0, col: 0, bold: true }],
      },
    },
    ...months.map((m): SheetPart => ({
      kind: 'cash',
      month: m,
      closes: data.closes,
      tab: cashTab(m, data.closes),
    })),
    { kind: 'kept', table: daily },
    { kind: 'kept', table: items },
    { kind: 'kept', table: categories },
    {
      kind: 'whole',
      tab: {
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
          [],
          ['Total', '', '', '', `=SUM(E2:E${String(data.stock.length + 1)})`],
        ],
        formats: [
          ...data.stock.flatMap((s, i) => (s.isLow ? [{ row: i + 1, col: 5, red: true }] : [])),
          { row: data.stock.length + 2, col: 0, cols: 5, bold: true },
        ],
      },
    },
    { kind: 'kept', table: cupsTab(data.cups, data.cupsEarlier) },
    { kind: 'kept', table: timingsTab(data.timings) },
    { kind: 'kept', table: targetTab(data.targets) },
    { kind: 'kept', table: expenses },
  ];
}

/** Every tab whole, as a new sheet gets it. */
export const wholeTab = (part: SheetPart): Tab =>
  part.kind === 'kept' ? dayTableTab(part.table) : part.tab;

export function outletTabs(data: OutletExport, now: Date): Tab[] {
  return outletSheet(data, now).map(wholeTab);
}
