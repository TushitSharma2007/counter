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
  });
}
