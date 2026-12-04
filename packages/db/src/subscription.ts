// Where a business's subscription stands, for the owner's screens in the POS. Sold and renewed
// from Counter HQ; once it has ended and the grace days are over, the back office locks.
import type { Db } from './client.ts';
import type { Subscription } from './contracts/hq.ts';

export async function fetchMySubscription(db: Db, orgId: string): Promise<Subscription> {
  const { data, error } = await db.rpc('my_subscription', { p_org: orgId });
  if (error) throw error;
  return data as unknown as Subscription;
}

/** True when menu, staff, bills and the log book are locked. Billing never is. */
export function backOfficeLocked(subscription: Subscription | undefined): boolean {
  return subscription?.state === 'locked';
}

/**
 * An owner's set-up link carries a one-time code; this spends it and signs them in. Returns the
 * reason in words when it can't (used already, or expired).
 */
export async function verifySetupLink(
  db: Db,
  tokenHash: string,
  type: 'invite' | 'magiclink',
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const { data, error } = await db.auth.verifyOtp({ token_hash: tokenHash, type });
  if (error || !data.session) {
    const used = /expired|invalid/i.test(error?.message ?? '');
    return {
      ok: false,
      reason: used
        ? 'This link was already used, or it has expired.'
        : 'Couldn’t open this link. Check your internet and try again.',
    };
  }
  return { ok: true };
}

/** An owner who opened their set-up link chooses their password. */
export async function setOwnPassword(db: Db, password: string): Promise<void> {
  const { error } = await db.auth.updateUser({ password });
  if (error) throw error;
}
