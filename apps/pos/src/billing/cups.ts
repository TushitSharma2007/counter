// The outlet's cups at the counter (none: the Cups button stays hidden).
import { fetchOutletCups, type DeviceAuth } from '@repo/db';
import { useQuery } from '@tanstack/react-query';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';

export const outletCupsKey = (outletId: string) => ['outlet-cups', outletId];

export function useOutletCups(outletId: string, device: DeviceAuth) {
  const online = useOnline();
  return useQuery({
    queryKey: outletCupsKey(outletId),
    enabled: online,
    staleTime: 60_000,
    queryFn: () => fetchOutletCups(db, outletId, device),
  });
}
