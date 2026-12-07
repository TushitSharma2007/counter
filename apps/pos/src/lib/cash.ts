import {
  countPaise,
  NOTES,
  type CashMovement,
  type CashPurpose,
  type NoteCount,
} from '@repo/pos-core';
import { formatINR } from '@repo/ui';

/** "₹49 short", "₹10 over", "Matches". */
export function differenceText(paise: number): string {
  if (paise === 0) return 'Matches';
  return `${formatINR(Math.abs(paise))} ${paise < 0 ? 'short' : 'over'}`;
}

/** Common reasons for cash in or out that isn't a top-up, withdrawal or expense. */
export const CASH_REASONS = {
  out: ['Staff advance', 'Vendor payment', 'Refund to customer'],
  in: ['Owner added cash', 'Found in drawer'],
} as const;

/** What the drawer's cash in and out can be for, in the order the counter sees them. */
export const PURPOSES: Record<'in' | 'out', { value: CashPurpose; label: string }[]> = {
  in: [
    { value: 'top_up', label: 'Change top-up' },
    { value: 'other', label: 'Other' },
  ],
  out: [
    { value: 'expense', label: 'Expense' },
    { value: 'withdrawal', label: 'Owner took cash' },
    { value: 'other', label: 'Other' },
  ],
};

export const PURPOSE_LABEL: Record<CashPurpose, string> = {
  top_up: 'Change top-up',
  withdrawal: 'Owner took cash',
  expense: 'Expense',
  other: 'Other',
};

/** Expenses usually paid from the drawer; the names match the Expenses page. */
export const DRAWER_EXPENSES = [
  'Milk & dairy',
  'Coffee & tea',
  'Groceries',
  'Packaging',
  'Gas',
  'Water',
  'Cleaning',
  'Repairs',
  'Transport',
  'Salaries',
  'Other',
] as const;

export type CountMode = 'total' | 'notes';

/** A note count's total, or null when a row can't be real (the pad never makes one). */
export function safeCount(count: NoteCount): number | null {
  try {
    return countPaise(count);
  } catch {
    return null;
  }
}

/** How a movement reads in the drawer: an expense by its category, the rest by their reason. */
export function movementLabel(m: Pick<CashMovement, 'reason' | 'purpose' | 'category'>): string {
  if (m.purpose === 'expense' && m.category) {
    return m.reason === m.category ? m.category : `${m.category} · ${m.reason}`;
  }
  return m.reason;
}

/** "Expense", "Owner took cash", or plain "Cash in" / "Cash out". */
export function movementKind(m: Pick<CashMovement, 'kind' | 'purpose'>): string {
  const purpose = m.purpose ?? 'other';
  if (purpose !== 'other') return PURPOSE_LABEL[purpose];
  return m.kind === 'in' ? 'Cash in' : 'Cash out';
}

/** "₹500 × 12 · ₹100 × 4 · …": a kept note count, largest first. */
export function noteCountText(count: NoteCount): string {
  return NOTES.filter((n) => (count[`${n}`] ?? 0) > 0)
    .map((n) => `₹${n} × ${count[`${n}`] ?? 0}`)
    .join(' · ');
}
