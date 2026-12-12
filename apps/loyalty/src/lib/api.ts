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
export interface OutletView {
  id: string;
  name: string;
  city: string | null;
  /** This outlet's stamps for the reward; null = the program's. */
  stampsNeeded: number | null;
}

/** What loyalty_card returns: one card per outlet the customer collects at. */
export interface CardView {
  merchant: { name: string; slug: string; outlets: OutletView[] };
  program: ProgramInput | null;
  me: { name: string; phone: string } | null;
  cards: { id: string; outletId: string; stamps: number; lifetimeStamps: number }[];
  rewards: {
    id: string;
    title: string;
    code: string;
    expiresAt: string | null;
    outletId: string;
  }[];
  pending: { id: string; createdAt: string; outletId: string } | null;
}

export function fetchCard(slug: string): Promise<CardView | null> {
  return api.rpc<CardView | null>('loyalty_card', { p_slug: slug });
}

/** The loyalty-stamp function's answers. */
export type TapReply = { intentId: string; slug: string } | { error: string; message: string };
interface Claimed {
  slug: string;
  outletId?: string;
  repeat?: boolean;
}
export type ClaimReply =
  | (Claimed & { status: 'approved'; stampsAdded?: number; rewards?: string[] })
  | (Claimed & { status: 'pending' })
  | (Claimed & { status: 'rejected'; message?: string })
  | { error: string; message: string };
/** First tap: the newest bill there with a number and no card yet, masked. */
export type SuggestReply = { hint: string; name: string | null } | { none: true };

/** Words for an error the server or the network gave. */
export function problem(e: unknown): string {
  return e instanceof Error ? e.message : 'Something went wrong. Try again.';
}
