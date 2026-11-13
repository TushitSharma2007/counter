// The business's subscription (sold from Counter HQ). Once it has ended and the grace days are
// over, the back office locks: menu, staff and tablets, bills and the log book. Billing never does.
import { backOfficeLocked, fetchMySubscription, listManagedOutlets } from '@repo/db';
import { useQuery } from '@tanstack/react-query';
import { redirect } from '@tanstack/react-router';
import { db } from './db.ts';

async function mySubscription() {
  const outlets = await listManagedOutlets(db);
  const orgId = outlets[0]?.orgId;
  return orgId ? fetchMySubscription(db, orgId) : undefined;
}

export function useSubscription() {
  return useQuery({ queryKey: ['subscription'], queryFn: mySubscription, staleTime: 5 * 60_000 });
}

/** For back-office routes: send a locked business back to My outlets, which says why. */
export async function requireBackOffice(): Promise<void> {
  const subscription = await mySubscription().catch(() => undefined);
  if (backOfficeLocked(subscription)) throw redirect({ to: '/home' });
}
