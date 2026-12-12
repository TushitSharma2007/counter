// The loyalty site's only way to the server (CLAUDE.md §2: through @repo/db). The small client,
// with the sign-in kept in our own cookie (worker/session.ts) so Safari keeps it.
import { createLite, LiteError } from '@repo/db/lite';
import type { ProgramInput } from '@repo/loyalty-core';

const env = import.meta.env as Record<string, string | undefined>;
export const api = createLite({
  url: env.VITE_SUPABASE_URL ?? '',
  publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  cookieSession: '/session',
});

export { LiteError };

/** What loyalty_card returns. */
export interface CardView {
  merchant: { name: string; slug: string; outlets: { name: string; city: string | null }[] };
  program: ProgramInput | null;
  me: { name: string; phone: string } | null;
  card: { id: string; stamps: number; points: number; lifetimeStamps: number } | null;
  rewards: { id: string; title: string; code: string; expiresAt: string | null }[];
  pending: { id: string; createdAt: string } | null;
}

export function fetchCard(slug: string): Promise<CardView | null> {
  return api.rpc<CardView | null>('loyalty_card', { p_slug: slug });
}

/** The loyalty-stamp function's answers. */
export type TapReply = { intentId: string; slug: string } | { error: string; message: string };
export type ClaimReply =
  | { status: 'approved'; slug: string; stampsAdded?: number; rewards?: string[]; repeat?: boolean }
  | { status: 'pending'; slug: string; repeat?: boolean }
  | { status: 'rejected'; slug: string; message?: string; repeat?: boolean }
  | { error: string; message: string };

/** Words for an error the server or the network gave. */
export function problem(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}
