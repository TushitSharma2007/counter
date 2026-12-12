// The customer's own pages (rating, eBill): a tiny client with no sign-in, and a look-up that waits
// a little for a bill that may still be on its way from the counter.
import { createLite } from '@repo/db/lite';
import { useEffect, useState } from 'react';

const env = import.meta.env as Record<string, string | undefined>;
export const api = createLite({
  url: env.VITE_SUPABASE_URL ?? '',
  publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  storageKey: 'counter.feedback',
});

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LOOKS = 4;
const LOOK_AGAIN_MS = 4_000;

export type Lookup<T> =
  { state: 'loading' } | { state: 'missing'; retry?: () => void } | { state: 'found'; data: T };

/** Calls `fn(p_order)` until the bill turns up, a few times, then says it is missing. */
export function useBillLookup<T>(fn: string, orderId: string): Lookup<T> {
  const valid = UUID.test(orderId);
  const [round, setRound] = useState(0);
  const [result, setResult] = useState<Lookup<T>>(
    valid ? { state: 'loading' } : { state: 'missing' },
  );

  useEffect(() => {
    if (!valid) return;
    let live = true;
    let timer: number | undefined;
    const retry = () => {
      setResult({ state: 'loading' });
      setRound((r) => r + 1);
    };
    const look = (left: number) => {
      api
        .rpc<T | null>(fn, { p_order: orderId })
        .catch(() => null)
        .then((found) => {
          if (!live) return;
          if (found) setResult({ state: 'found', data: found });
          else if (left > 1) {
            timer = window.setTimeout(() => {
              look(left - 1);
            }, LOOK_AGAIN_MS);
          } else setResult({ state: 'missing', retry });
        })
        .catch(() => undefined);
    };
    look(LOOKS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [fn, orderId, valid, round]);

  return result;
}
