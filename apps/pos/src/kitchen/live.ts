// The outlet's running orders and kitchen tickets, kept live: realtime when this screen has a
// signed-in session, and a refresh every few seconds either way (a tablet whose cashier signed in
// offline has no session, and realtime can drop on a weak connection).
import { fetchOutletLive, watchOutletLive, type DeviceAuth } from '@repo/db';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';

const EVERY_MS = 8_000;

export function outletLiveKey(outletId: string) {
  return ['outlet-live', outletId] as const;
}

export function useOutletLive(outletId: string, device?: DeviceAuth, enabled = true) {
  const online = useOnline();
  const queryClient = useQueryClient();
  const deviceId = device?.deviceId;
  const secret = device?.secret;

  const query = useQuery({
    queryKey: outletLiveKey(outletId),
    enabled: enabled && online,
    queryFn: () =>
      fetchOutletLive(
        db,
        outletId,
        deviceId ? { deviceId, ...(secret ? { secret } : {}) } : undefined,
      ),
    refetchInterval: EVERY_MS,
    refetchOnWindowFocus: true,
  });

  useEffect(() => {
    if (!enabled || !online) return;
    let stop: (() => void) | undefined;
    let closed = false;
    void db.auth.getSession().then(({ data }) => {
      if (closed || !data.session) return;
      stop = watchOutletLive(db, outletId, () => {
        void queryClient.invalidateQueries({ queryKey: outletLiveKey(outletId) });
      });
    });
    return () => {
      closed = true;
      stop?.();
    };
  }, [enabled, online, outletId, queryClient]);

  return query;
}
