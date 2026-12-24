import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@repo/types';
import type { DbConfig } from './env.ts';

export type Db = SupabaseClient<Database>;

/**
 * The one place a Supabase client is created. Feature code receives a `Db`, never the SDK.
 * `storageKey` keeps a second sign-in apart on the same site (the Imprint merchant console next
 * to a customer's card).
 */
export function createDb(config: DbConfig, options: { storageKey?: string } = {}): Db {
  return createClient<Database>(config.url, config.publishableKey, {
    ...(options.storageKey ? { auth: { storageKey: options.storageKey } } : {}),
    global: { fetch: fetchWithTimeout },
  });
}

/** Longest a request may take. A counter's own requests are small; anything slower is stuck. */
export const REQUEST_TIMEOUT_MS = 30_000;

/**
 * fetch with a time limit. On a dropped kiosk connection or a PC waking from sleep, a request can
 * wait for an answer that never comes; with no limit it held the sync (and the auth lock) for good,
 * so no bill or day close left the counter until Counter was restarted (Coffee Century, 23 Dec).
 */
export function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new DOMException('The request took too long', 'TimeoutError'));
  }, timeoutMs);
  const outer = init.signal;
  const onAbort = () => {
    controller.abort(outer?.reason);
  };
  if (outer) {
    if (outer.aborted) onAbort();
    else outer.addEventListener('abort', onAbort, { once: true });
  }
  return fetch(input, { ...init, signal: controller.signal }).finally(() => {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onAbort);
  });
}
