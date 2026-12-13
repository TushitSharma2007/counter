// Opening on time: minutes against the outlet's set opening and closing times, in words.

/** "1 h 5 min", "12 min". */
export function minutesText(minutes: number): string {
  const m = Math.abs(Math.trunc(minutes));
  if (m < 60) return `${String(m)} min`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${String(h)} h` : `${String(h)} h ${String(rest)} min`;
}

/** Opening: late minutes (0 when on time or early). */
export function openingText(lateMinutes: number): string {
  return lateMinutes <= 0 ? 'On time' : `${minutesText(lateMinutes)} late`;
}

/** Closing: negative closed early, positive closed late. */
export function closingText(closeMinutes: number): string {
  if (closeMinutes === 0) return 'On time';
  return `${minutesText(closeMinutes)} ${closeMinutes < 0 ? 'early' : 'late'}`;
}
