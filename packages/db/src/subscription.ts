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

/** An owner who opened their set-up link chooses their password. */
export async function setOwnPassword(db: Db, password: string): Promise<void> {
  const { error } = await db.auth.updateUser({ password });
  if (error) throw error;
}
