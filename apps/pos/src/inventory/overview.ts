import type { StockLevel, StockReportRow } from '@repo/db';

/** Days of use the "days left" bars measure against. */
export const USE_WINDOW = 14;

export interface DaysLeft {
  materialId: string;
  name: string;
  unit: StockLevel['unit'];
  qty: number;
  /** What a day uses on average: sold, used in batches and wasted over the window. */
  perDay: number;
  /** Whole days the stock lasts at that rate; 0 when none is left. */
  days: number;
}

/** How long each material in use lasts at its recent daily use, soonest first. */
export function daysLeft(used: StockReportRow[], stock: StockLevel[]): DaysLeft[] {
  const out: DaysLeft[] = [];
  for (const s of stock) {
    const row = used.find((r) => r.materialId === s.materialId);
    if (!row) continue;
    const perDay = (row.sold + row.usedInBatches + row.wasted) / USE_WINDOW;
    if (perDay <= 0) continue;
    out.push({
      materialId: s.materialId,
      name: s.name,
      unit: s.unit,
      qty: s.qty,
      perDay,
      days: Math.max(0, Math.floor(s.qty / perDay)),
    });
  }
  return out.sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
}

export type DayState = 'counted' | 'missed' | 'today' | 'ahead';

/** Every day of today's month with whether stock was counted on it. */
export function countCalendar(
  today: string,
  counted: string[],
): { day: string; date: number; state: DayState }[] {
  const [y = 0, m = 1] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const done = new Set(counted);
  return Array.from({ length: last }, (_, i) => {
    const day = `${String(y)}-${String(m).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
    const state: DayState = done.has(day)
      ? 'counted'
      : day === today
        ? 'today'
        : day < today
          ? 'missed'
          : 'ahead';
    return { day, date: i + 1, state };
  });
}

/** The first and last day of today's month. */
export function monthOf(today: string): { from: string; to: string } {
  const [y = 0, m = 1] = today.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const ym = `${String(y)}-${String(m).padStart(2, '0')}`;
  return { from: `${ym}-01`, to: `${ym}-${String(last).padStart(2, '0')}` };
}
