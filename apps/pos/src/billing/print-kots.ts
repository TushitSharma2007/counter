// Whether this device prints a slip for every KOT it sends (a printer by the bar or kitchen).
// Per device: one counter may have a kitchen printer, another not.
const KEY = 'counter.print-kots';

export function printsKots(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function setPrintsKots(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Private window: it just won't be remembered.
  }
}
