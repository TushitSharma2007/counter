// A counter with the KOT printer can print the tickets other devices send too: a captain takes the
// order on a phone, the slip comes out here. Off unless switched on, so two counters with printers
// never both print the same ticket.
import type { LiveKot, LiveOrder } from '@repo/db';

const ON_KEY = 'counter.print-remote-kots';
const DONE_KEY = 'counter.printed-remote-kots';
/** Older than this and the kitchen has it already (this device was off or offline). */
const FRESH_MS = 30 * 60_000;
const KEEP = 300;

/** Tickets printed here, with how many of their changes were on paper by then. */
export type Printed = Record<string, number>;

export interface RemoteSlip {
  kot: LiveKot;
  order: LiveOrder;
  /** Items taken off since it was printed; without it, the ticket itself. */
  change?: LiveKot['changes'][number];
}

export function printsRemoteKots(): boolean {
  try {
    return localStorage.getItem(ON_KEY) === '1';
  } catch {
    return false;
  }
}

/** Switching it on starts from now: what is already live counts as printed. */
export function setPrintsRemoteKots(on: boolean, live: LiveOrder[]): void {
  try {
    localStorage.setItem(ON_KEY, on ? '1' : '0');
  } catch {
    return;
  }
  if (on) markPrinted(live.flatMap((o) => o.kots));
}

export function printedRemoteKots(): Printed {
  try {
    return JSON.parse(localStorage.getItem(DONE_KEY) ?? '{}') as Printed;
  } catch {
    return {};
  }
}

export function markPrinted(kots: Pick<LiveKot, 'id' | 'changes'>[]): void {
  const done = { ...printedRemoteKots() };
  for (const k of kots) {
    // Re-added at the end, so the oldest fall off first.
    Reflect.deleteProperty(done, k.id);
    done[k.id] = k.changes.length;
  }
  try {
    localStorage.setItem(
      DONE_KEY,
      JSON.stringify(Object.fromEntries(Object.entries(done).slice(-KEEP))),
    );
  } catch {
    // Storage full or blocked: worst case a slip prints twice.
  }
}

/** What this device still has to print of the tickets sent from other devices. */
export function remoteSlips(
  live: LiveOrder[],
  deviceId: string,
  printed: Printed,
  nowMs: number,
): RemoteSlip[] {
  return live
    .flatMap((order) => order.kots.map((kot) => ({ order, kot })))
    .filter(({ kot }) => kot.deviceId !== deviceId)
    .flatMap(({ order, kot }): RemoteSlip[] => {
      const before = printed[kot.id];
      if (before !== undefined) {
        return kot.changes.slice(before).map((change) => ({ kot, order, change }));
      }
      const fresh = nowMs - Date.parse(kot.createdAt) < FRESH_MS;
      return fresh && !kot.cancelled ? [{ kot, order }] : [];
    });
}
