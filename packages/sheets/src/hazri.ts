// Attendance from Hazri (the staff attendance app, its own project): each outlet's sheet gets an
// Attendance tab with IN, OUT and minutes worked (MENUT) per person per day, read with the café's
// Hazri key from Hazri's `integration` function. Hazri decides attendance; Counter only copies it.
import { z } from 'zod';
import type { SheetValue, Tab } from './client.ts';
import { asText } from './layout.ts';

/** Hazri's live integration function (a public address; the key is what protects it). */
export const HAZRI_URL = 'https://egquexfrowgechrdsncp.supabase.co/functions/v1/integration';

export const HazriLink = z.object({
  key: z.string(),
  name: z.string(),
  outlets: z.array(z.object({ outletId: z.string(), shopId: z.string(), shopName: z.string() })),
});
export type HazriLink = z.infer<typeof HazriLink>;

export const HazriAttendance = z.object({
  org: z.object({ name: z.string(), customerId: z.string().nullable() }),
  from: z.string(),
  to: z.string(),
  today: z.string(),
  shops: z.array(z.object({ id: z.string(), name: z.string() })),
  days: z.array(
    z.object({
      day: z.string(),
      shopId: z.string(),
      employeeId: z.string(),
      name: z.string(),
      /** The person's shift (HH:MM) when they have one; late is measured from its start. */
      shiftStart: z.string().nullish(),
      shiftEnd: z.string().nullish(),
      status: z.string().nullable(),
      halfDay: z.boolean(),
      inAt: z.string().nullable(),
      outAt: z.string().nullable(),
      outKind: z.string().nullable(),
      late: z.boolean(),
      minutes: z.number().nullable(),
    }),
  ),
});
export type HazriAttendance = z.infer<typeof HazriAttendance>;
export type HazriDay = HazriAttendance['days'][number];

export class HazriError extends Error {}

/** Reads a café's attendance from Hazri. Throws HazriError with the reason in words. */
export async function fetchHazri(
  key: string,
  from: string,
  to: string,
  fetchFn: typeof fetch = fetch,
  url = HAZRI_URL,
): Promise<HazriAttendance> {
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-hazri-key': key },
      body: JSON.stringify({ from, to }),
    });
  } catch {
    throw new HazriError('Couldn’t reach Hazri.');
  }
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const message = z.object({ error: z.string() }).safeParse(body);
    throw new HazriError(message.success ? message.data.error : 'Hazri didn’t answer.');
  }
  return HazriAttendance.parse(body);
}

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

const STATUS: Record<string, string> = {
  present: 'Present',
  late: 'Late',
  absent: 'Absent',
  leave: 'Leave',
  paid_leave: 'Paid leave',
};

/** When the shop opened and closed each day, from the counter's drawers. */
export type ShopTimes = Map<string, { openedAt: string | null; closedAt: string | null }>;

const clockOf = (at: string | null | undefined) => (at ? time.format(new Date(at)) : '');

/**
 * The outlet's Attendance tab: a row per person per day, newest first, with their shift and
 * when the shop opened and closed that day (from the counter).
 */
export function attendanceTab(
  days: HazriDay[],
  shopName: string,
  shop: ShopTimes = new Map(),
): Tab {
  const values: SheetValue[][] = [
    [
      'Day',
      'Staff',
      'Shift',
      'IN',
      'OUT',
      'MENUT (minutes worked)',
      'Hours',
      'Status',
      'Checked out by',
      'Shop opened (counter)',
      'Shop closed (counter)',
    ],
  ];
  const formats: Tab['formats'] = [];
  const rows = [...days].sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));
  for (const d of rows) {
    const row = values.length;
    const status = `${STATUS[d.status ?? ''] ?? (d.inAt ? 'Present' : '')}${d.halfDay ? ', half day' : ''}`;
    if (d.late || d.status === 'absent') formats.push({ row, col: 7, red: true });
    const times = shop.get(d.day);
    values.push([
      d.day,
      asText(d.name),
      d.shiftStart ? `${d.shiftStart}${d.shiftEnd ? ` – ${d.shiftEnd}` : ''}` : 'Shop hours',
      d.inAt ? time.format(new Date(d.inAt)) : '',
      d.outAt ? time.format(new Date(d.outAt)) : d.inAt ? 'Still in' : '',
      d.minutes ?? '',
      d.minutes === null ? '' : Math.round((d.minutes / 60) * 100) / 100,
      status,
      d.outKind === 'self'
        ? 'Themselves'
        : d.outKind === 'auto'
          ? 'At closing'
          : d.outKind === 'admin'
            ? 'Owner'
            : '',
      clockOf(times?.openedAt),
      times ? (times.closedAt ? clockOf(times.closedAt) : 'Still open') : '',
    ]);
  }
  if (rows.length === 0) values.push([`No attendance from Hazri for ${shopName} yet.`]);
  return { title: 'Attendance', table: rows.length > 0, values, formats };
}
