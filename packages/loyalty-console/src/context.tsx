import type { Db } from '@repo/db';
import { createContext, useContext, type ReactNode } from 'react';

// The console runs inside Counter and on the Imprint site, each with its own signed-in client.
const DbContext = createContext<Db | null>(null);

export function ConsoleProvider({ db, children }: { db: Db; children: ReactNode }) {
  return <DbContext.Provider value={db}>{children}</DbContext.Provider>;
}

export function useDb(): Db {
  const db = useContext(DbContext);
  if (!db) throw new Error('Wrap the loyalty console in <ConsoleProvider>.');
  return db;
}

/** A server's words for a failure, or a plain fallback. */
export function failure(e: unknown, fallback: string): string {
  return e instanceof Error ? e.message : fallback;
}
