// Today's numbers, kept live: the database adds them up, and a Realtime listener asks again a
// moment after a bill is saved or voided anywhere in the business.
import { fetchSalesSummary, fetchSalesTargets, watchBills } from '@repo/db';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { db } from '../lib/db.ts';

const SETTLE_MS = 1_200; // a burst of synced bills becomes one refetch

export function useLiveSummary(orgId: string | undefined, day: string, outletId?: string) {
  const queryClient = useQueryClient();
  const key = ['sales-summary', orgId, day, outletId ?? 'all'];

  useEffect(() => {
    if (!orgId) return;
    let timer = 0;
    const stop = watchBills(db, orgId, () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void queryClient.invalidateQueries({ queryKey: ['sales-summary', orgId] });
      }, SETTLE_MS);
    });
    return () => {
      window.clearTimeout(timer);
      stop();
    };
  }, [orgId, queryClient]);

  return useQuery({
    queryKey: key,
    enabled: Boolean(orgId),
    queryFn: () =>
      fetchSalesSummary(db, { orgId: orgId ?? '', day, ...(outletId ? { outletId } : {}) }),
    // In case a Realtime message is missed (phone asleep, network blip).
    refetchInterval: 60_000,
  });
}

/** Under the 'sales-summary' key, so a bill anywhere refreshes it with the rest of the dashboard. */
export function useTargets(orgId: string | undefined, day: string) {
  return useQuery({
    queryKey: ['sales-summary', orgId, 'targets', day],
    enabled: Boolean(orgId),
    queryFn: () => fetchSalesTargets(db, orgId ?? '', day),
    refetchInterval: 60_000,
  });
}
