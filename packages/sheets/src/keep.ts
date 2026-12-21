// Tabs that keep the café's own changes. A day-by-day table has a Total row of formulas on top
// and its header under it; each hour Counter rewrites only the last two business days (and fills
// in days the sheet doesn't have yet). Older rows stay exactly as the café left them, typed
// numbers and their own formulas included, and the totals add up whatever is there.
import type { CellFormat, SheetValue, Tab } from './client.ts';

/** How many business days back Counter still rewrites: today and yesterday. */
export const LIVE_DAYS = 2;

/** The first business day that is still rewritten; days before it keep the café's changes. */
export function liveFrom(today: string): string {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (LIVE_DAYS - 1));
  return d.toISOString().slice(0, 10);
}

/** How long after a late close its day is rewritten again: a couple of hourly runs and more. */
export const LATE_CLOSE_MS = 48 * 60 * 60 * 1000;

/**
 * Older days whose drawers closed lately (a day closed after it was left open): Counter rewrites
 * them once more, so their closing reaches the day-by-day tabs.
 */
export function lateCloses(
  timings: readonly { day: string; closedAt: string | null }[],
  from: string,
  now: Date,
): Set<string> {
  return new Set(
    timings
      .filter(
        (t) =>
          t.day < from &&
          t.closedAt !== null &&
          now.getTime() - Date.parse(t.closedAt) < LATE_CLOSE_MS,
      )
      .map((t) => t.day),
  );
}

/** A1 column letters for a 0-based column: 0 -> A, 25 -> Z, 26 -> AA. */
export function colName(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A cell read back from Google: a day as "YYYY-MM-DD", whether it came back as a date or text. */
export function readDay(value: unknown): string | null {
  if (typeof value === 'number' && Number.isFinite(value) && value > 20000 && value < 80000) {
    // Sheets counts days from 30 Dec 1899.
    return new Date(Date.UTC(1899, 11, 30) + Math.round(value) * 86_400_000)
      .toISOString()
      .slice(0, 10);
  }
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  return null;
}

export interface DayRow {
  day: string;
  /** The row's cells; `n` is its row number in the sheet (from 1), for formulas on the row. */
  cells: (n: number) => SheetValue[];
  /** Columns (from 0) shown in red. */
  red?: number[];
}

export interface DayTable {
  title: string;
  header: string[];
  /** Columns (from 0) added up in the Total row. */
  sums: number[];
  rows: DayRow[];
}

/** Rows of a kept table start here (0-based): Total is row 1, the header row 2. */
export const HEAD = 2;

function totalsRow(t: DayTable): SheetValue[] {
  const row: SheetValue[] = ['Total'];
  for (let c = 1; c < t.header.length; c++) {
    const l = colName(c);
    // From the header row down, so rows added under the header are always inside the range.
    row.push(t.sums.includes(c) ? `=SUM(${l}2:${l})` : '');
  }
  return row;
}

const pad = (cells: SheetValue[], width: number) => {
  const out = cells.slice(0, width);
  while (out.length < width) out.push('');
  return out;
};

/** Newest day first; rows of the same day keep their order. */
const newestFirst = (rows: DayRow[]) =>
  rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => b.r.day.localeCompare(a.r.day) || a.i - b.i)
    .map((x) => x.r);

function headFormats(width: number): CellFormat[] {
  return [
    { row: 0, col: 0, cols: width, bold: true },
    { row: 1, col: 0, cols: width, bold: true },
  ];
}

/** The whole table, for a new tab or one still in the old layout. */
export function dayTableTab(t: DayTable): Tab {
  const width = t.header.length;
  const values: SheetValue[][] = [totalsRow(t), t.header];
  const formats = headFormats(width);
  for (const r of newestFirst(t.rows)) {
    const at = values.length;
    values.push(pad(r.cells(at + 1), width));
    for (const c of r.red ?? []) formats.push({ row: at, col: c, red: true });
  }
  return { title: t.title, table: false, frozen: HEAD, values, formats };
}

/** True when the tab already has the kept layout: Total on row 1, this header on row 2. */
export function isKeptLayout(t: Pick<DayTable, 'header'>, columnA: unknown[]): boolean {
  return columnA[0] === 'Total' && columnA[1] === t.header[0];
}

export type RowChange =
  { insert: { at: number; count: number } } | { delete: { at: number; count: number } };

export interface Patch {
  title: string;
  /** Rows added or removed, in the order to apply them (0-based sheet rows). */
  rows: RowChange[];
  frozen?: number;
  /** Ranges whose colours and bold are cleared before `formats` are applied. */
  resets: { row: number; col: number; rows: number; cols: number }[];
  formats: CellFormat[];
  /** Values to write, top-left cell (0-based) and rows of values. */
  writes: { row: number; col: number; values: SheetValue[][] }[];
}

interface Run {
  day: string | null;
  start: number;
  count: number;
}

/**
 * What to change in a kept tab that already has the layout. `days` is column A under the header
 * (a day, or null for a blank or a note the café added). Days from `from` on are rewritten from
 * Counter; days before it keep their rows, and a day the sheet has no rows for is added where it
 * belongs.
 */
export function planDayTable(
  t: DayTable,
  days: (string | null)[],
  from: string,
  /** Older days to rewrite anyway: their drawer closed late. */
  also: ReadonlySet<string> = new Set(),
): Patch {
  const width = t.header.length;
  // Rows of the same day next to each other; a blank row goes with the day above it.
  const runs: Run[] = [];
  days.forEach((day, i) => {
    const last = runs.at(-1);
    if (last && (day === null || day === last.day)) last.count += 1;
    else runs.push({ day, start: i, count: 1 });
  });
  const have = new Set(runs.map((r) => r.day).filter((d): d is string => d !== null));
  const fresh = new Map<string, DayRow[]>();
  for (const r of newestFirst(t.rows)) {
    const list = fresh.get(r.day) ?? [];
    list.push(r);
    fresh.set(r.day, list);
  }

  // Each change: replace `remove` sheet rows at `at` with these rows.
  const changes: { at: number; remove: number; rows: DayRow[]; day: string }[] = [];
  const done = new Set<string>();
  for (const run of runs) {
    if (run.day === null || (run.day < from && !also.has(run.day))) continue;
    changes.push({
      at: run.start,
      remove: run.count,
      rows: fresh.get(run.day) ?? [],
      day: run.day,
    });
    done.add(run.day);
  }
  for (const [day, rows] of fresh) {
    if (done.has(day) || (day < from && have.has(day) && !also.has(day))) continue;
    // Before the first run of an older day; at the bottom when every run is newer.
    const older = runs.find((r) => r.day !== null && r.day < day);
    changes.push({ at: older ? older.start : days.length, remove: 0, rows, day });
  }

  // Top to bottom (newer day first where two land in the same place): where each one ends up.
  changes.sort((a, b) => a.at - b.at || b.day.localeCompare(a.day));
  const patch: Patch = {
    title: t.title,
    rows: [],
    frozen: HEAD,
    resets: [{ row: 0, col: 0, rows: HEAD, cols: width }],
    formats: headFormats(width),
    writes: [{ row: 0, col: 0, values: [totalsRow(t), t.header] }],
  };
  let shift = 0;
  const placed: { at: number; remove: number; add: number }[] = [];
  for (const c of changes) {
    const top = HEAD + c.at + shift;
    if (c.rows.length > 0) {
      patch.writes.push({
        row: top,
        col: 0,
        values: c.rows.map((r, i) => pad(r.cells(top + i + 1), width)),
      });
      patch.resets.push({ row: top, col: 0, rows: c.rows.length, cols: width });
      c.rows.forEach((r, i) => {
        for (const col of r.red ?? []) patch.formats.push({ row: top + i, col, red: true });
      });
    }
    placed.push({ at: c.at, remove: c.remove, add: c.rows.length });
    shift += c.rows.length - c.remove;
  }
  // Row changes go bottom up, so each one's position in the sheet as it was still holds.
  for (const p of [...placed].reverse()) {
    const at = HEAD + p.at;
    if (p.add > p.remove) {
      patch.rows.push({ insert: { at: at + p.remove, count: p.add - p.remove } });
    } else if (p.remove > p.add) {
      patch.rows.push({ delete: { at: at + p.add, count: p.remove - p.add } });
    }
  }
  return patch;
}
