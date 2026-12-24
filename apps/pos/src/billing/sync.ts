// The device's outbox and the background sync that empties it (CLAUDE.md §7).
import {
  myPersonalDevices,
  Outbox,
  reportDeviceSync,
  serverLastBillSeq,
  serverLastKotSeq,
  syncOutbox,
} from '@repo/db';
import { businessDate, financialYear } from '@repo/pos-core';
import type { SyncState } from '@repo/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';

/** One outbox per browser; bills from every device registered here live in it, by device id. */
export const outbox = new Outbox();

const EVERY_MS = 20_000;
/** A sync running longer than this is taken as stuck (requests time out after 30 seconds). */
const STUCK_MS = 2 * 60 * 1000;
/** How often a device tells the server what it holds when nothing has changed. */
const REPORT_MS = 5 * 60_000;

export interface SyncTarget {
  deviceId: string;
  /** A counter tablet's key; personal phones sync with the signed-in login. */
  secret?: string;
  dayCloseHour?: number;
}

/**
 * Whose records this screen answers for. A counter tablet: its own. Someone's own phone or
 * computer: everything kept in this browser, so nothing made under an older code is forgotten.
 */
export async function devicesHere({ deviceId, secret }: SyncTarget): Promise<string[]> {
  if (secret) return [deviceId];
  return [...new Set([deviceId, ...(await outbox.deviceIds())])];
}

async function countHere(target: SyncTarget): Promise<{ queued: number; failed: number }> {
  const each = await Promise.all((await devicesHere(target)).map((id) => outbox.pending(id)));
  return {
    queued: each.reduce((n, c) => n + c.queued, 0),
    failed: each.reduce((n, c) => n + c.failed, 0),
  };
}

/** Sends what this login made here under another code (an older one, or at another outlet). */
async function syncOthers(deviceId: string): Promise<void> {
  const waiting: string[] = [];
  for (const id of await outbox.deviceIds()) {
    if (id !== deviceId && (await outbox.pending(id)).queued > 0) waiting.push(id);
  }
  // Only this person's own: someone else's would be refused, and marked so for good.
  for (const id of await myPersonalDevices(db, waiting)) await syncOutbox(db, outbox, id);
}

export interface SyncView {
  state: SyncState;
  queued: number;
  failed: number;
  /** Sync now (after a bill, or when someone taps the indicator). */
  kick: () => void;
}

export function useSync({ deviceId, secret, dayCloseHour = 4 }: SyncTarget): SyncView {
  const online = useOnline();
  const [counts, setCounts] = useState({ queued: 0, failed: 0 });
  const [syncing, setSyncing] = useState(false);
  /** When the sync now running started, or 0 when none is. */
  const running = useRef(0);
  /** Something changed while a sync was running: go again as soon as it ends. */
  const again = useRef(false);
  /** The last report sent: what it said, and when. */
  const reported = useRef({ key: '', at: 0 });

  const refresh = useCallback(async () => {
    setCounts(await countHere({ deviceId, ...(secret ? { secret } : {}) }));
  }, [deviceId, secret]);

  const run = useCallback(async () => {
    if (!navigator.onLine) return;
    // A run going for longer than any request may take is stuck: start afresh beside it (every
    // send is idempotent), or that one stuck request holds every bill and day close back.
    if (running.current !== 0 && Date.now() - running.current < STUCK_MS) {
      again.current = true;
      return;
    }
    const started = Date.now();
    running.current = started;
    setSyncing(true);
    // A change that arrived mid-sync goes out now, not in 20 seconds.
    const goAgain = () => again.current && navigator.onLine;
    try {
      do {
        again.current = false;
        try {
          await syncOutbox(db, outbox, deviceId, secret);
          if (!secret) await syncOthers(deviceId);
        } catch {
          // Network or auth hiccup: the bills stay queued and we try again shortly.
        }
      } while (goAgain());
    } finally {
      if (running.current === started) running.current = 0;
      setSyncing(false);
      await refresh();
      // Tell the server what this device holds, when it changed or every few minutes.
      const now = await outbox.pending(deviceId);
      const shift = await outbox.openShift(deviceId);
      const key = `${String(now.queued)}/${String(now.failed)}/${shift?.open.businessDate ?? ''}`;
      if (key !== reported.current.key || Date.now() - reported.current.at > REPORT_MS) {
        await reportDeviceSync(db, outbox, deviceId, secret).then(
          () => {
            reported.current = { key, at: Date.now() };
          },
          () => undefined,
        );
      }
    }
  }, [deviceId, secret, refresh]);

  // When billing opens online: make sure this device's numbers carry on from the server's.
  useEffect(() => {
    if (!online) return;
    const fy = financialYear(new Date().toISOString());
    serverLastBillSeq(db, deviceId, fy, secret)
      .then((last) => outbox.catchUpCounter(deviceId, fy, last))
      .catch(() => undefined);
    const day = businessDate(new Date().toISOString(), dayCloseHour);
    serverLastKotSeq(db, deviceId, day, secret)
      .then((last) => outbox.catchUpKotCounter(deviceId, day, last))
      .catch(() => undefined);
  }, [online, deviceId, secret, dayCloseHour]);

  useEffect(() => {
    countHere({ deviceId, ...(secret ? { secret } : {}) }).then(setCounts, () => undefined);
    const first = online ? window.setTimeout(() => void run(), 0) : undefined;
    const id = window.setInterval(() => void run(), EVERY_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [online, run, deviceId, secret]);

  return {
    state: !online ? 'offline' : syncing && counts.queued > 0 ? 'syncing' : 'live',
    queued: counts.queued,
    failed: counts.failed,
    kick: () => {
      void refresh().then(run);
    },
  };
}
