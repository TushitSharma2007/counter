// Stamps waiting for this counter, kept live: realtime first, a slow look as well.
import { fetchStampQueue, loyaltyIsOn, watchStampQueue } from '@repo/db';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { db } from '../lib/db.ts';

/** Stamps waiting for this counter, live: whether loyalty is on, and the queue. */
export function useStampQueue(orgId: string, outletId: string) {
  const client = useQueryClient();
  const on = useQuery({
    queryKey: ['loyalty-on', orgId],
    queryFn: () => loyaltyIsOn(db, orgId),
    staleTime: 10 * 60_000,
  });
  const queue = useQuery({
    queryKey: ['stamp-queue', orgId],
    queryFn: () => fetchStampQueue(db, orgId),
    enabled: on.data === true,
    // Live through the database's changes; a slow look as well, in case the channel drops.
    refetchInterval: 60_000,
  });
  useEffect(() => {
    if (on.data !== true) return;
    return watchStampQueue(db, orgId, () => {
      void client.invalidateQueries({ queryKey: ['stamp-queue', orgId] });
    });
  }, [on.data, orgId, client]);
  const here = (queue.data ?? []).filter((s) => s.outletId === outletId);
  return { on: on.data === true, waiting: here, failed: queue.isError };
}
