// When a café's daily summary goes out. Times are India time (every café is in India for now;
// orgs.timezone is always Asia/Kolkata). A business day runs from the day-close hour to the same
// hour next day. An evening or night hour sends that day's sales; a morning hour (from day close
// to noon) sends the day before.

const IST_MS = 330 * 60 * 1000;

function addDays(date: string, days: number): string {
  const [y = 0, m = 1, d = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Whether this hour sends the day before (a morning hour) rather than that day. */
export function sendsDayBefore(sendHour: number, dayCloseHour: number): boolean {
  return sendHour >= dayCloseHour && sendHour < 12;
}

/** The moment a business day's summary is due. */
export function sendAt(businessDate: string, sendHour: number, dayCloseHour: number): Date {
  // A morning hour is the morning after; an hour before the day-close hour is after midnight.
  const nextDay = sendsDayBefore(sendHour, dayCloseHour) || sendHour < dayCloseHour;
  const [y = 0, m = 1, d = 1] = businessDate.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + (nextDay ? 1 : 0), sendHour) - IST_MS);
}

/**
 * The business day whose summary is due now, or null. A run that comes late (the scheduler can
 * be an hour or more behind) still sends it, up to `windowHours` after it was due.
 */
export function dueDay(
  now: Date,
  sendHour: number,
  dayCloseHour: number,
  windowHours = 12,
): string | null {
  const today = new Date(now.getTime() + IST_MS).toISOString().slice(0, 10);
  for (let back = 0; back <= 2; back += 1) {
    const day = addDays(today, -back);
    const at = sendAt(day, sendHour, dayCloseHour).getTime();
    if (at <= now.getTime() && now.getTime() - at < windowHours * 3_600_000) return day;
  }
  return null;
}

/** The business day a summary sent right now would cover (for a test send or a preview). */
export function currentDay(now: Date, dayCloseHour: number): string {
  return new Date(now.getTime() + IST_MS - dayCloseHour * 3_600_000).toISOString().slice(0, 10);
}

/** "11 pm", "9 am", "12 noon", "12 midnight". */
export function hourLabel(hour: number): string {
  if (hour === 0) return '12 midnight';
  if (hour === 12) return '12 noon';
  return hour < 12 ? `${hour} am` : `${hour - 12} pm`;
}
