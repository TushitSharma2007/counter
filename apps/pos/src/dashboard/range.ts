// The dashboard's date ranges, as business days (YYYY-MM-DD), worked out from today.
export const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: '7d', label: '7 days' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
] as const;
export type RangeKey = (typeof RANGES)[number]['value'];

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function rangeDays(key: RangeKey, today: string): { from: string; to: string } {
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = addDays(today, -1);
      return { from: y, to: y };
    }
    case '7d':
      return { from: addDays(today, -6), to: today };
    case 'month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'lastMonth': {
      const to = addDays(`${today.slice(0, 7)}-01`, -1);
      return { from: `${to.slice(0, 7)}-01`, to };
    }
  }
}

/** What a range is compared with, in words ("last Sunday", "the 7 days before"). */
export function compareLabel(key: RangeKey, from: string): string {
  const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'UTC' });
  switch (key) {
    case 'today':
    case 'yesterday':
      return `last ${weekday.format(new Date(`${from}T00:00:00Z`))}`;
    case '7d':
      return 'the 7 days before';
    case 'month':
      return 'the same days before';
    case 'lastMonth':
      return 'the month before';
  }
}

/** Change from `before` to `now` as a fraction, or undefined when there is nothing to compare. */
export function change(now: number, before: number): number | undefined {
  return before > 0 ? (now - before) / before : undefined;
}
