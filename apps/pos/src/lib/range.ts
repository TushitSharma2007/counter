// Date ranges for reports, in business days (YYYY-MM-DD). Months are calendar months.

export type RangeKey = 'today' | 'yesterday' | 'week' | 'month' | 'lastMonth' | 'custom';

export const RANGES: { value: RangeKey; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'week', label: 'Last 7 days' },
  { value: 'month', label: 'This month' },
  { value: 'lastMonth', label: 'Last month' },
  { value: 'custom', label: 'Pick dates' },
];

export function shiftDay(day: string, by: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

/** The from–to days for a preset, given today's business date. */
export function presetRange(
  key: Exclude<RangeKey, 'custom'>,
  today: string,
): { from: string; to: string } {
  const [y = 0, m = 1] = today.split('-').map(Number);
  const firstOf = (year: number, month: number) =>
    new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 10);
  switch (key) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const day = shiftDay(today, -1);
      return { from: day, to: day };
    }
    case 'week':
      return { from: shiftDay(today, -6), to: today };
    case 'month':
      return { from: firstOf(y, m), to: today };
    case 'lastMonth':
      return { from: firstOf(y, m - 1), to: shiftDay(firstOf(y, m), -1) };
  }
}
