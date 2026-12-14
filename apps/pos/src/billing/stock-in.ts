// Dispatches on the way from the central store, and what is running low here (the counter).
import { fetchCounterStock, type DeviceAuth } from '@repo/db';
import { useQuery } from '@tanstack/react-query';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';

export const counterStockKey = (outletId: string) => ['counter-stock', outletId];

export function useCounterStock(outletId: string, device: DeviceAuth) {
  const online = useOnline();
  return useQuery({
    queryKey: counterStockKey(outletId),
    enabled: online && outletId !== '',
    staleTime: 60_000,
    // A dispatch can leave the store any time: look again every few minutes.
    refetchInterval: 3 * 60_000,
    queryFn: () => fetchCounterStock(db, outletId, device),
  });
}
