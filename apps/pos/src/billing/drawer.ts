// The counter tablet's cash drawer for the day: started, cash in/out, closed. Kept in the outbox
// (works offline) and synced with bills.
import { effectivePayments, serverOpenShift, type StoredShift } from '@repo/db';
import {
  cashMovement,
  closeShift,
  openShift,
  summariseShift,
  type CashMovement,
  type CashPurpose,
  type NoteCount,
  type ShiftSummary,
} from '@repo/pos-core';
import { useCallback, useEffect, useState } from 'react';
import { db } from '../lib/db.ts';
import { outbox } from './sync.ts';

interface Who {
  membershipId: string | null;
  name: string;
}

export type Drawer =
  | { status: 'off' }
  | { status: 'loading' }
  | {
      status: 'none';
      /** What was counted at the last close, offered as today's opening cash. */
      lastCountedPaise?: number;
      /** The last close's note count, when it was counted that way. */
      lastCount?: NoteCount;
      start: (openingCashPaise: number, openingCount?: NoteCount) => Promise<void>;
    }
  | {
      status: 'open';
      shift: StoredShift;
      summary: ShiftSummary;
      move: (movement: MoveInput) => Promise<void>;
      close: (
        counted: CloseInput,
        onClosed: (day: { shift: StoredShift; summary: ShiftSummary }) => void,
      ) => Promise<void>;
      /** After a bill or a void. */
      refresh: () => void;
    };

export interface MoveInput {
  kind: CashMovement['kind'];
  purpose: CashPurpose;
  /** Expenses only. */
  category?: string;
  amountPaise: number;
  reason: string;
}

export interface CloseInput {
  countedCashPaise: number;
  closingCount?: NoteCount;
  countedUpiPaise: number | null;
  countedCardPaise: number | null;
  note: string;
}

export async function summaryFor(shift: StoredShift): Promise<ShiftSummary> {
  const bills = await outbox.shiftBills(shift.deviceId, shift.id);
  return summariseShift(
    shift.open,
    shift.movements,
    bills.map((b) => ({
      payments: effectivePayments(b),
      totalPaise: b.payload.totals.totalPaise,
      voided: b.void !== undefined,
    })),
    await outbox.shiftReceipts(shift.id),
  );
}

export function useDrawer({
  enabled,
  deviceId,
  secret,
  by,
  dayCloseHour,
}: {
  /** Only counter tablets keep a drawer; owners' phones don't. */
  enabled: boolean;
  deviceId: string;
  secret?: string;
  by: Who;
  dayCloseHour?: number;
}): Drawer {
  const [state, setState] = useState<
    | { status: 'loading' }
    | { status: 'none'; lastCountedPaise?: number; lastCount?: NoteCount }
    | { status: 'open'; shift: StoredShift; summary: ShiftSummary }
  >({ status: 'loading' });

  const show = useCallback(
    async (shift: StoredShift | undefined) => {
      if (shift) {
        setState({ status: 'open', shift, summary: await summaryFor(shift) });
        return;
      }
      const last = await outbox.lastClosedShift(deviceId);
      const counted = last?.close?.countedCashPaise;
      const count = last?.close?.closingCount;
      setState({
        status: 'none',
        ...(counted === undefined ? {} : { lastCountedPaise: counted }),
        ...(count === undefined ? {} : { lastCount: count }),
      });
    },
    [deviceId],
  );

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const load = async () => {
      let shift = await outbox.openShift(deviceId);
      // A tablet whose storage was wiped carries on with the day the server has.
      if (!shift && navigator.onLine) {
        const server = await serverOpenShift(db, deviceId, secret).catch(() => null);
        if (server) shift = await outbox.adoptShift(server.open, server.movements);
      }
      if (!cancelled) await show(shift);
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [enabled, deviceId, secret, show]);

  if (!enabled) return { status: 'off' };
  if (state.status === 'loading') return state;
  if (state.status === 'none') {
    return {
      ...state,
      start: async (openingCashPaise, openingCount) => {
        const open = openShift({
          deviceId,
          openingCashPaise,
          ...(openingCount ? { openingCount } : {}),
          by,
          now: new Date().toISOString(),
          ...(dayCloseHour === undefined ? {} : { dayCloseHour }),
        });
        await show(await outbox.startShift(open));
      },
    };
  }

  const { shift, summary } = state;
  return {
    status: 'open',
    shift,
    summary,
    move: async ({ kind, purpose, category, amountPaise, reason }) => {
      const movement = cashMovement({
        shiftId: shift.id,
        kind,
        purpose,
        ...(category === undefined ? {} : { category }),
        amountPaise,
        reason,
        by,
        now: new Date().toISOString(),
      });
      await show(await outbox.addCashMovement(deviceId, movement));
    },
    close: async (counted, onClosed) => {
      const fresh = await summaryFor(shift);
      const closed = await outbox.endShift(
        deviceId,
        closeShift({
          shiftId: shift.id,
          countedCashPaise: counted.countedCashPaise,
          ...(counted.closingCount ? { closingCount: counted.closingCount } : {}),
          countedUpiPaise: counted.countedUpiPaise,
          countedCardPaise: counted.countedCardPaise,
          expectedCashPaise: fresh.expectedCashPaise,
          note: counted.note,
          by,
          now: new Date().toISOString(),
        }),
      );
      // The closed day shows first, so the start screen doesn't flash up behind it.
      onClosed({ shift: closed, summary: fresh });
      await show(undefined);
    },
    refresh: () => {
      void show(shift);
    },
  };
}
