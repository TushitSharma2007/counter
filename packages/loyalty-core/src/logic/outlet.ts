// Each outlet runs its own card and may set how many stamps earn the reward (owner, 12 Dec
// 2026). The business's program says what the reward is; the outlet's number replaces the last
// tier's. Type-only imports, so the card page can use it without the rules schema (§8 budget).
import type { Tier } from './program.ts';

type TierLike = Pick<Tier, 'at'>;

/**
 * The tiers at one outlet: the last tier moves to `stampsNeeded`, and any earlier tier that
 * would no longer come before it is dropped. Unchanged when the outlet hasn't set a number.
 */
export function tiersForOutlet<T extends TierLike>(
  tiers: readonly T[],
  stampsNeeded: number | null | undefined,
): T[] {
  const last = tiers.at(-1);
  if (!last || !stampsNeeded) return [...tiers];
  return [...tiers.slice(0, -1).filter((t) => t.at < stampsNeeded), { ...last, at: stampsNeeded }];
}

/** "98•••••210": enough for the customer to recognise their number, not to read it. */
export function maskPhone(phone: string): string {
  return `${phone.slice(0, 2)}•••••${phone.slice(-3)}`;
}
