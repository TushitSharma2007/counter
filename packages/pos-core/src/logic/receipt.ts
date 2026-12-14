// Money taken from a customer that isn't a bill's payment that day (docs/PARITY_PLAN.md §4):
// a due paid back, an advance for an order to be made later, or an advance given back. Made on
// the device (works offline) and synced; a cash receipt belongs to the drawer it went into.
import { businessDate, uuidv7, type TakenBy } from './order.ts';

export type ReceiptKind = 'due' | 'advance' | 'refund';

export interface Receipt {
  id: string;
  deviceId: string;
  /** The counter tablet's open drawer; none on an owner's phone. */
  shiftId: string | null;
  businessDate: string;
  kind: ReceiptKind;
  customerPhone: string;
  /** Advance and refund: the running order (which becomes the bill). */
  orderId: string | null;
  mode: TakenBy;
  amountPaise: number;
  note: string | null;
  by: { membershipId: string | null; name: string };
  at: string;
}

const MAX_PAISE = 100_000_000; // ₹10 lakh, as the database allows

export function makeReceipt(input: {
  kind: ReceiptKind;
  deviceId: string;
  shiftId?: string | null;
  customerPhone: string;
  orderId?: string | null;
  mode: TakenBy;
  amountPaise: number;
  note?: string;
  by: Receipt['by'];
  now: string;
  dayCloseHour?: number;
  /** The counter's open day (its drawer); the clock and dayCloseHour decide when there is none. */
  businessDay?: string;
  newId?: () => string;
}): Receipt {
  if (!/^[6-9]\d{9}$/.test(input.customerPhone)) {
    throw new RangeError('A receipt needs the customer’s 10-digit phone');
  }
  if (
    !Number.isInteger(input.amountPaise) ||
    input.amountPaise < 1 ||
    input.amountPaise > MAX_PAISE
  ) {
    throw new RangeError(`Amount ${input.amountPaise} is out of range`);
  }
  if (input.kind !== 'due' && !input.orderId) {
    throw new RangeError('An advance belongs to an order');
  }
  const note = input.note?.trim() ?? '';
  if (note.length > 200) throw new RangeError('The note is too long');
  return {
    id: (input.newId ?? uuidv7)(),
    deviceId: input.deviceId,
    shiftId: input.shiftId ?? null,
    businessDate: input.businessDay ?? businessDate(input.now, input.dayCloseHour),
    kind: input.kind,
    customerPhone: input.customerPhone,
    orderId: input.kind === 'due' ? null : (input.orderId ?? null),
    mode: input.mode,
    amountPaise: input.amountPaise,
    note: note === '' ? null : note,
    by: input.by,
    at: input.now,
  };
}

/** What's left of an order's advance: taken, minus anything given back. */
export function advanceHeld(receipts: readonly Pick<Receipt, 'kind' | 'amountPaise'>[]): number {
  return receipts.reduce(
    (sum, r) =>
      r.kind === 'advance' ? sum + r.amountPaise : r.kind === 'refund' ? sum - r.amountPaise : sum,
    0,
  );
}

/**
 * How an advance settles a bill: it pays as much of the bill as it covers; anything over the bill
 * is given back to the customer (a refund receipt).
 */
export function applyAdvance(
  totalPaise: number,
  advancePaise: number,
): { usePaise: number; leftToPayPaise: number; giveBackPaise: number } {
  const held = Math.max(0, advancePaise);
  const use = Math.min(held, totalPaise);
  return { usePaise: use, leftToPayPaise: totalPaise - use, giveBackPaise: held - use };
}

/** Receipts merged by id: the same receipt known here and on the server counts once. */
export function mergeReceipts<T extends { id: string }>(...lists: readonly (readonly T[])[]): T[] {
  const byId = new Map<string, T>();
  for (const list of lists) for (const r of list) if (!byId.has(r.id)) byId.set(r.id, r);
  return [...byId.values()];
}
