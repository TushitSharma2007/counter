// Clock times of an outlet ("08:30") and of moments, in India.
/** Minutes past midnight in India. */
export function istMinutes(iso: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Kolkata',
  })
    .format(new Date(iso))
    .split(':')
    .map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
export const clockMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
export const clockLabel = (hhmm: string) => {
  const mins = clockMinutes(hhmm);
  const d = new Date(Date.UTC(2000, 0, 1, Math.floor(mins / 60), mins % 60));
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(d);
};
