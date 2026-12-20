import { getMe, listManagedOutlets } from '@repo/db';
import { useQuery } from '@tanstack/react-query';
import { db } from '../lib/db.ts';
import { useSubscription } from '../lib/subscription.ts';
import { visibleNav } from './owner-nav.ts';

/** The back-office menu this person may see: owner-only settings, the store if there is one. */
export function useOwnerNav() {
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const places = useQuery({
    queryKey: ['stock-places'],
    queryFn: () => listManagedOutlets(db, { withStore: true }),
  });
  const subscription = useSubscription();
  const groups = visibleNav({
    owner: me.data?.role === 'owner',
    hasStore: Boolean(places.data?.some((o) => o.isStore)),
    locked: subscription.data?.state === 'locked',
  });
  return { me: me.data, groups };
}
