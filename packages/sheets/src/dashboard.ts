// The owner dashboard: one Google Sheet per café across every outlet, in place of the café's
// Mother File. Built from the same data as each outlet's sheet: sales against the weekly target,
// discounts, dues given and paid back, cash short or over at day close, expenses, purchases and
// how late each outlet opened. Pure: the sync passes the outlets' exports in.
import type { CellFormat, SheetValue, Tab } from './client.ts';
import type { AccountsExport } from './accounts.ts';
import { asText, type OutletExport } from './layout.ts';

export interface DashboardOutlet {
  name: string;
  data: OutletExport;
  /** For purchases; left out, purchases show as 0. */
  accounts?: AccountsExport;
}

const rupees = (paise: number) => Math.round(paise) / 100;
const pct = (part: number, whole: number) => (whole > 0 ? Math.round((part / whole) * 100) : null);

/** The Sunday a week starts on, for a yyyy-mm-dd day. */
export function sundayOf(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** One outlet's numbers for one business day. */
export interface DayLine {
  day: string;
  outlet: string;
  bills: number;
  salesPaise: number;
  targetPaise: number | null;
  discountPaise: number;
  duePaise: number;
  duesBackPaise: number;
  /** Counted less expected at day close, over every drawer: below 0 is short. */
  shortPaise: number | null;
  expensesPaise: number;
  purchasesPaise: number;
  openedAt: string | null;
  lateMinutes: number | null;
}

/** Every outlet's days, newest first, then by outlet. Days with nothing at all are left out. */
export function dayLines(outlets: DashboardOutlet[]): DayLine[] {
  const lines: DayLine[] = [];
  for (const o of outlets) {
    const days = new Set<string>([
      ...o.data.days.map((d) => d.day),
      ...o.data.closes.map((c) => c.day),
      ...o.data.timings.map((t) => t.day),
    ]);
    for (const day of days) {
      if (day < o.data.from || day > o.data.to) continue;
      const sale = o.data.days.find((d) => d.day === day);
      const closes = o.data.closes.filter((c) => c.day === day && c.countedPaise !== null);
      const timing = o.data.timings.find((t) => t.day === day);
      const purchases = (o.accounts?.purchases ?? [])
        .filter((p) => p.day === day)
        .reduce((s, p) => s + p.amountPaise, 0);
      lines.push({
        day,
        outlet: o.name,
        bills: sale?.bills ?? 0,
        salesPaise: sale?.salesPaise ?? 0,
        targetPaise: o.data.targets.find((t) => t.day === day)?.dayTargetPaise ?? null,
        discountPaise: sale?.discountPaise ?? 0,
        duePaise: sale?.duePaise ?? 0,
        duesBackPaise: sale?.duesReceivedPaise ?? 0,
        shortPaise:
          closes.length === 0
            ? null
            : closes.reduce((s, c) => s + (c.countedPaise ?? 0) - c.expectedPaise, 0),
        expensesPaise: sale?.expensesPaise ?? 0,
        purchasesPaise: purchases,
        openedAt: timing?.openedAt ?? null,
        lateMinutes: timing?.lateMinutes ?? null,
      });
    }
  }
  return lines.sort((a, b) => b.day.localeCompare(a.day) || a.outlet.localeCompare(b.outlet));
}

const HEAD = [
  'Sales',
  'Bills',
  'Target',
  '% of target',
  'Discounts',
  'Dues given',
  'Dues paid back',
  'Cash short (-) or over',
  'Expenses',
  'Purchases',
];

interface Sums {
  bills: number;
  salesPaise: number;
  targetPaise: number | null;
  discountPaise: number;
  duePaise: number;
  duesBackPaise: number;
  shortPaise: number | null;
  expensesPaise: number;
  purchasesPaise: number;
}

function sum(lines: DayLine[]): Sums {
  const add = (f: (l: DayLine) => number) => lines.reduce((s, l) => s + f(l), 0);
  const targets = lines.filter((l) => l.targetPaise !== null);
  const shorts = lines.filter((l) => l.shortPaise !== null);
  return {
    bills: add((l) => l.bills),
    salesPaise: add((l) => l.salesPaise),
    targetPaise: targets.length ? targets.reduce((s, l) => s + (l.targetPaise ?? 0), 0) : null,
    discountPaise: add((l) => l.discountPaise),
    duePaise: add((l) => l.duePaise),
    duesBackPaise: add((l) => l.duesBackPaise),
    shortPaise: shorts.length ? shorts.reduce((s, l) => s + (l.shortPaise ?? 0), 0) : null,
    expensesPaise: add((l) => l.expensesPaise),
    purchasesPaise: add((l) => l.purchasesPaise),
  };
}

/** The money columns, and where they go red: under target, short. */
function cells(s: Sums, row: number, first: number, formats: CellFormat[]): SheetValue[] {
  const ofTarget = s.targetPaise === null ? null : pct(s.salesPaise, s.targetPaise);
  if (ofTarget !== null && ofTarget < 100) formats.push({ row, col: first + 3, red: true });
  if (s.shortPaise !== null && s.shortPaise < 0) formats.push({ row, col: first + 7, red: true });
  return [
    rupees(s.salesPaise),
    s.bills,
    s.targetPaise === null ? '' : rupees(s.targetPaise),
    ofTarget === null ? '' : `${String(ofTarget)}%`,
    rupees(s.discountPaise),
    rupees(s.duePaise),
    rupees(s.duesBackPaise),
    s.shortPaise === null ? '' : rupees(s.shortPaise),
    rupees(s.expensesPaise),
    rupees(s.purchasesPaise),
  ];
}

/** Each outlet and all of them together, for today, the week so far and this month. */
export function summaryTab(outlets: DashboardOutlet[], lines: DayLine[], today: string): Tab {
  const formats: CellFormat[] = [];
  const week = sundayOf(today);
  const month = today.slice(0, 7);
  const values: SheetValue[][] = [['Period', 'Outlet', ...HEAD]];
  const periods: [string, (l: DayLine) => boolean][] = [
    ['Today', (l) => l.day === today],
    ['This week (from Sunday)', (l) => l.day >= week && l.day <= today],
    ['This month', (l) => l.day.startsWith(month)],
  ];
  for (const [label, keep] of periods) {
    for (const o of [...outlets.map((x) => x.name), 'All outlets']) {
      const these = lines.filter((l) => keep(l) && (o === 'All outlets' || l.outlet === o));
      values.push([label, asText(o), ...cells(sum(these), values.length, 2, formats)]);
      if (o === 'All outlets')
        formats.push({ row: values.length - 1, col: 0, cols: 12, bold: true });
    }
  }
  return { title: 'Today and this week', table: true, values, formats };
}

/** A row per week (from Sunday) per outlet, newest first, with every outlet together. */
export function weeklyTab(outlets: DashboardOutlet[], lines: DayLine[]): Tab {
  const formats: CellFormat[] = [];
  const values: SheetValue[][] = [
    ['Week from', 'Outlet', ...HEAD, 'Days opened late', 'Minutes late'],
  ];
  const weeks = [...new Set(lines.map((l) => sundayOf(l.day)))].sort().reverse();
  for (const w of weeks) {
    for (const o of [...outlets.map((x) => x.name), 'All outlets']) {
      const these = lines.filter(
        (l) => sundayOf(l.day) === w && (o === 'All outlets' || l.outlet === o),
      );
      if (these.length === 0) continue;
      const late = these.filter((l) => (l.lateMinutes ?? 0) > 0);
      values.push([
        w,
        asText(o),
        ...cells(sum(these), values.length, 2, formats),
        late.length,
        late.reduce((s, l) => s + (l.lateMinutes ?? 0), 0),
      ]);
      if (late.length > 0) formats.push({ row: values.length - 1, col: 12, cols: 2, red: true });
      if (o === 'All outlets')
        formats.push({ row: values.length - 1, col: 0, cols: 14, bold: true });
    }
  }
  return { title: 'Weekly', table: true, values, formats };
}

const timeFmt = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** A row per day per outlet, newest first. */
export function dailyTab(lines: DayLine[]): Tab {
  const formats: CellFormat[] = [];
  const values: SheetValue[][] = [['Day', 'Outlet', ...HEAD, 'Opened at', 'Minutes late']];
  for (const l of lines) {
    const row = values.length;
    if ((l.lateMinutes ?? 0) > 0) formats.push({ row, col: 13, red: true });
    values.push([
      l.day,
      asText(l.outlet),
      ...cells(sum([l]), row, 2, formats),
      l.openedAt ? timeFmt.format(new Date(l.openedAt)) : '',
      l.lateMinutes ?? '',
    ]);
  }
  return { title: 'Daily', table: true, values, formats };
}

/** Every tab of the owner dashboard, in order. */
export function dashboardTabs(orgName: string, outlets: DashboardOutlet[], now: Date): Tab[] {
  const today =
    outlets
      .map((o) => o.data.to)
      .sort()
      .at(-1) ?? now.toISOString().slice(0, 10);
  const lines = dayLines(outlets);
  const updated = timeFmt.format(now);
  const about: Tab = {
    title: 'Read me',
    table: false,
    values: [
      [asText(`${orgName} · Owner dashboard`)],
      [`Every outlet together, updated by Counter every hour (last at ${updated}).`],
      [''],
      ['Today and this week: each outlet and all of them, against the weekly sales target.'],
      [
        'Weekly: a row per week from Sunday, per outlet: sales against target, discounts, dues, cash short or over, expenses, purchases, and late openings.',
      ],
      ['Daily: the same for each day, with the time each outlet opened.'],
      [''],
      ['Red: under target, cash short, or opened late.'],
      [
        'Counter rewrites these tabs every hour, so changes made in them are lost. Add your own tabs for notes and formulas; Counter leaves them alone.',
      ],
    ],
    formats: [{ row: 0, col: 0, bold: true }],
  };
  return [about, summaryTab(outlets, lines, today), weeklyTab(outlets, lines), dailyTab(lines)];
}
