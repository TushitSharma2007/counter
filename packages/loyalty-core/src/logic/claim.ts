// Deciding one stamp request (LOYALTY_SPEC §5.3): run the rules, then approve now, wait for the
// counter, or refuse with a reason. Pure; the loyalty-stamp function does the reading and writing.
import { evaluate, type CardState } from './evaluate.ts';
import { tiersForOutlet } from './outlet.ts';
import { Program, type Reward } from './program.ts';
import { rewardTitle } from './titles.ts';

export { rewardTitle };

export type StampMode = 'bill_match' | 'staff_approval' | 'automatic';
export type StampMethod = 'nfc_basic' | 'qr_static' | 'nfc_424' | 'qr_rotating';

/** Basic tags and printed QR codes can be copied, so they never stamp on their own. */
const BASIC: readonly StampMethod[] = ['nfc_basic', 'qr_static'];

export interface ClaimInput {
  /** The merchant's program as stored (validated here); null when not set up. */
  program: unknown;
  stampMode: StampMode;
  method: StampMethod;
  card: CardState;
  outletId: string;
  at: string;
  /** A recent paid bill with this customer's number at this outlet, not used for a stamp yet. */
  matchedOrderId: string | null;
  /** How recent that bill has to be (bill_match), for the refusal's words. */
  billMatchMinutes?: number;
  /** This outlet's stamps for the reward; null = the business's number. */
  stampsNeeded?: number | null;
  /** True when someone at the counter pressed Approve. */
  approvedByStaff: boolean;
}

export interface RewardOut {
  tierIndex: number | 'birthday';
  title: string;
  reward: Reward;
  expiresAt: string;
}

export type ClaimDecision =
  | { kind: 'reject'; reason: string; retryAt?: string }
  | { kind: 'pending' }
  | {
      kind: 'approve';
      count: number;
      next: CardState;
      rewards: RewardOut[];
      posOrderId: string | null;
      reason: string;
    };

export function decideClaim(input: ClaimInput): ClaimDecision {
  const parsed = Program.safeParse(input.program);
  if (!parsed.success) return { kind: 'reject', reason: 'This café hasn’t set up its card yet.' };

  const program = { ...parsed.data, tiers: tiersForOutlet(parsed.data.tiers, input.stampsNeeded) };
  const result = evaluate(program, input.card, { at: input.at, outletId: input.outletId });
  if (result.rejected) {
    return {
      kind: 'reject',
      reason: result.rejected.message,
      ...(result.rejected.retryAt ? { retryAt: result.rejected.retryAt } : {}),
    };
  }

  const billMatched = input.stampMode === 'bill_match' && input.matchedOrderId !== null;
  const automatic = input.stampMode === 'automatic' && !BASIC.includes(input.method);
  // Bill match is strict: no recent bill with their number, no stamp (owner, 12 Dec 2026).
  if (input.stampMode === 'bill_match' && !billMatched && !input.approvedByStaff) {
    const minutes = input.billMatchMinutes ?? 5;
    return {
      kind: 'reject',
      reason: `No bill with your number here in the last ${String(minutes)} minutes. Ask the counter to put your number on the bill, then tap again.`,
    };
  }
  if (!input.approvedByStaff && !billMatched && !automatic) return { kind: 'pending' };

  return {
    kind: 'approve',
    count: result.stampsAdded,
    next: result.next,
    rewards: result.rewardsUnlocked.map((g) => ({
      tierIndex: g.tierIndex,
      title: rewardTitle(g.reward),
      reward: g.reward,
      expiresAt: g.expiresAt,
    })),
    posOrderId: input.matchedOrderId,
    reason: input.approvedByStaff
      ? 'Approved at the counter'
      : billMatched
        ? 'Bill matched'
        : 'Tapped',
  };
}
