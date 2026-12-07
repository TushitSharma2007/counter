// Counting the drawer note by note, and checking what the POS says against what was received, mode
// by mode: the café's OPENING/CLOSING sheet (docs/PARITY_PLAN.md §7.1). Pure.

/** Indian notes and coins in use, in rupees, largest first. (₹2000 notes are withdrawn.) */
export const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1] as const;
export type Note = (typeof NOTES)[number];

/** How many of each note or coin: { "500": 12, "100": 4 }. Missing means none. */
export type NoteCount = Partial<Record<`${Note}`, number>>;

const MAX_PIECES = 99_999;

/** The count's value in paise. Throws on a count that can't be real (negative, fractional, huge). */
export function countPaise(count: NoteCount): number {
  let total = 0;
  for (const note of NOTES) {
    const pieces = count[`${note}`] ?? 0;
    if (!Number.isInteger(pieces) || pieces < 0 || pieces > MAX_PIECES) {
      throw new RangeError(`₹${String(note)} count ${String(pieces)} is not a count`);
    }
    total += pieces * note * 100;
  }
  return total;
}

/** The count without empty rows, as it is kept. */
export function tidyCount(count: NoteCount): NoteCount {
  countPaise(count); // checks it
  const out: NoteCount = {};
  for (const note of NOTES) {
    const pieces = count[`${note}`] ?? 0;
    if (pieces > 0) out[`${note}`] = pieces;
  }
  return out;
}

export type CheckedMode = 'cash' | 'upi' | 'card';

export interface ModeCheck {
  mode: CheckedMode;
  /** What the POS says came in by this mode. */
  posPaise: number;
  /** What was counted or received; null when nobody checked it. */
  actualPaise: number | null;
  /** Actual minus POS: negative is short. Null when not checked. */
  differencePaise: number | null;
}

export interface Reconciliation {
  rows: ModeCheck[];
  /** Across the modes that were checked. */
  final: { posPaise: number; actualPaise: number; differencePaise: number };
  /** Every checked mode matches. */
  balanced: boolean;
}

/**
 * POS against actual for cash, UPI and card. Cash POS is what should be in the drawer (opening,
 * sales, receipts and movements); UPI and card are what should have reached the bank.
 */
export function reconcile(
  expected: { cashPaise: number; upiPaise: number; cardPaise: number },
  actual: { cashPaise: number | null; upiPaise: number | null; cardPaise: number | null },
): Reconciliation {
  const row = (mode: CheckedMode, pos: number, got: number | null): ModeCheck => ({
    mode,
    posPaise: pos,
    actualPaise: got,
    differencePaise: got === null ? null : got - pos,
  });
  const rows = [
    row('cash', expected.cashPaise, actual.cashPaise),
    row('upi', expected.upiPaise, actual.upiPaise),
    row('card', expected.cardPaise, actual.cardPaise),
  ];
  const checked = rows.filter((r) => r.actualPaise !== null);
  const final = {
    posPaise: checked.reduce((s, r) => s + r.posPaise, 0),
    actualPaise: checked.reduce((s, r) => s + (r.actualPaise ?? 0), 0),
    differencePaise: checked.reduce((s, r) => s + (r.differencePaise ?? 0), 0),
  };
  return { rows, final, balanced: checked.every((r) => r.differencePaise === 0) };
}
