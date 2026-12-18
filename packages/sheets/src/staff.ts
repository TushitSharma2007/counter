// Staff performance: each person's sales at the counter next to the hours they worked (from
// Hazri), a row per person per month, newest month first. Names are matched between Counter and
// Hazri (case and spacing ignored), so the same person should have the same name in both.
import type { SheetValue, Tab } from './client.ts';
import type { HazriDay } from './hazri.ts';
import { asText, type OutletExport } from './layout.ts';

const monthLabel = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase();
const rupees = (paise: number) => Math.round(paise) / 100;

interface Row {
  month: string;
  name: string;
  daysWorked: number;
  minutes: number;
  lateDays: number;
  bills: number;
  salesPaise: number;
}

export function staffRows(sales: OutletExport['staff'], days: HazriDay[]): Row[] {
  const rows = new Map<string, Row>();
  const row = (day: string, name: string) => {
    const month = day.slice(0, 7);
    const k = `${month}|${key(name)}`;
    let r = rows.get(k);
    if (!r) {
      r = {
        month,
        name: name.trim(),
        daysWorked: 0,
        minutes: 0,
        lateDays: 0,
        bills: 0,
        salesPaise: 0,
      };
      rows.set(k, r);
    }
    return r;
  };
  for (const s of sales) {
    const r = row(s.day, s.name);
    r.bills += s.bills;
    r.salesPaise += s.salesPaise;
  }
  for (const d of days) {
    if (!d.inAt) continue;
    const r = row(d.day, d.name);
    r.daysWorked += 1;
    r.minutes += d.minutes ?? 0;
    if (d.late) r.lateDays += 1;
  }
  return [...rows.values()].sort(
    (a, b) =>
      b.month.localeCompare(a.month) || b.salesPaise - a.salesPaise || a.name.localeCompare(b.name),
  );
}

/** The outlet's Staff tab. Without a Hazri link, hours stay empty and sales still show. */
export function staffTab(sales: OutletExport['staff'], days: HazriDay[], linked: boolean): Tab {
  const values: SheetValue[][] = [
    [
      'Month',
      'Staff',
      'Days worked',
      'Hours worked',
      'Late days',
      'Bills',
      'Sales (₹)',
      'Average bill (₹)',
      'Sales per hour worked (₹)',
    ],
  ];
  const formats: Tab['formats'] = [];
  const rows = staffRows(sales, days);
  for (const r of rows) {
    const hours = Math.round((r.minutes / 60) * 100) / 100;
    if (r.lateDays > 0) formats.push({ row: values.length, col: 4, red: true });
    values.push([
      monthLabel.format(new Date(`${r.month}-01T00:00:00Z`)),
      asText(r.name),
      linked ? r.daysWorked : '',
      linked ? hours : '',
      linked ? r.lateDays : '',
      r.bills,
      rupees(r.salesPaise),
      r.bills > 0 ? rupees(r.salesPaise / r.bills) : '',
      linked && r.minutes > 0 && r.salesPaise > 0 ? rupees(r.salesPaise / (r.minutes / 60)) : '',
    ]);
  }
  if (rows.length === 0) values.push(['No bills or attendance yet.']);
  values.push([]);
  values.push([
    linked
      ? 'Hours come from Hazri and sales from the counter. A person is matched by name, so use the same name in both.'
      : 'Link this café to Hazri in Counter HQ to see days and hours worked next to sales.',
  ]);
  return { title: 'Staff', table: rows.length > 0, values, formats };
}
