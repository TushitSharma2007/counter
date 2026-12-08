// The seller's Google account, connected once in Counter HQ (OAuth for an installed app, with
// PKCE). Counter asks only for drive.file: it can reach the folders and sheets it made itself,
// nothing else in the seller's Drive.
import { z } from 'zod';

export const GOOGLE_SCOPES = ['openid', 'email', 'https://www.googleapis.com/auth/drive.file'];
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export interface GoogleAccount {
  email: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  rootFolderId: string | null;
}

export const GoogleAccountRow = z.object({
  email: z.string(),
  clientId: z.string(),
  clientSecret: z.string(),
  refreshToken: z.string(),
  rootFolderId: z.string().nullable(),
});

/** Why a Google call failed, in words for the seller or the owner. */
export class GoogleError extends Error {
  // A plain field, not a constructor parameter property: Counter HQ loads this file through
  // Node's type stripping, which doesn't support those.
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleError';
    this.status = status;
  }
}

export const RECONNECT = 'Google access has stopped. Connect Google again in Counter HQ.';

export function base64url(bytes: Uint8Array | string): string {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let binary = '';
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64url(text: string): string {
  const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(binary, (c) => c.charCodeAt(0)));
}

/** A PKCE pair: the verifier stays on this PC, the challenge goes to Google. */
export async function pkce(): Promise<{ verifier: string; challenge: string }> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return { verifier, challenge: base64url(new Uint8Array(digest)) };
}

export function authUrl(p: {
  clientId: string;
  redirectUri: string;
  state: string;
  challenge: string;
}): string {
  const q = new URLSearchParams({
    client_id: p.clientId,
    redirect_uri: p.redirectUri,
    response_type: 'code',
    scope: GOOGLE_SCOPES.join(' '),
    access_type: 'offline',
    // Always ask, so Google always sends a refresh token.
    prompt: 'consent',
    state: p.state,
    code_challenge: p.challenge,
    code_challenge_method: 'S256',
  });
  return `${AUTH_URL}?${q.toString()}`;
}

const TokenReply = z.object({
  access_token: z.string(),
  refresh_token: z.string().optional(),
  id_token: z.string().optional(),
});

/** Swaps the code Google sent back for a refresh token and the account's email. */
export async function exchangeCode(
  p: {
    clientId: string;
    clientSecret: string;
    code: string;
    verifier: string;
    redirectUri: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<{ email: string; refreshToken: string }> {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: p.code,
      code_verifier: p.verifier,
      client_id: p.clientId,
      client_secret: p.clientSecret,
      redirect_uri: p.redirectUri,
    }).toString(),
  });
  if (!res.ok) throw new GoogleError(`Google sign-in failed (${String(res.status)})`, res.status);
  const body = TokenReply.parse(await res.json());
  if (!body.refresh_token || !body.id_token) {
    throw new GoogleError('Google didn’t give lasting access. Try connecting again.', 400);
  }
  // The id token came straight from Google over TLS; only its email is read.
  const claims = z
    .object({ email: z.string() })
    .parse(JSON.parse(fromBase64url(body.id_token.split('.')[1] ?? '')));
  return { email: claims.email, refreshToken: body.refresh_token };
}

/** A fresh access token (an hour) from the stored refresh token. */
export async function accessToken(
  account: Pick<GoogleAccount, 'clientId' | 'clientSecret' | 'refreshToken'>,
  fetchFn: typeof fetch = fetch,
): Promise<string> {
  const res = await fetchFn(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: account.refreshToken,
      client_id: account.clientId,
      client_secret: account.clientSecret,
    }).toString(),
  });
  if (res.status === 400 || res.status === 401) throw new GoogleError(RECONNECT, 401);
  if (!res.ok) throw new GoogleError(`Google sign-in failed (${String(res.status)})`, res.status);
  return TokenReply.parse(await res.json()).access_token;
}

/** Tells Google to forget Counter's access (on disconnect). Best effort. */
export async function revokeToken(token: string, fetchFn: typeof fetch = fetch): Promise<void> {
  await fetchFn(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
    method: 'POST',
  }).catch(() => undefined);
}
