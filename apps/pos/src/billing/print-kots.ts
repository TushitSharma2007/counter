// Whether this device prints KOT slips (a printer by the bar or kitchen). On unless switched off:
// most counters print almost every KOT. Per device: one counter may have no printer.
const KEY = 'counter.print-kots';

export function printsKots(): boolean {
  try {
    return localStorage.getItem(KEY) !== '0';
  } catch {
    return true;
  }
}

export function setPrintsKots(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Private window: it just won't be remembered.
  }
}
