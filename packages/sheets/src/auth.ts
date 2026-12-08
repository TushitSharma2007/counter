// Signing in to Google as Counter's service account: a JWT signed with its private key (RS256,
// through WebCrypto, so this runs in Deno, browsers and Node) is swapped for an access token.
// The key lives only in the edge function's secrets.
import { z } from 'zod';

export const ServiceAccount = z.object({
  client_email: z.email(),
  private_key: z.string().includes('PRIVATE KEY'),
  token_uri: z.url().default('https://oauth2.googleapis.com/token'),
});
export type ServiceAccount = z.infer<typeof ServiceAccount>;

export const SHEETS_SCOPE = 'https://www.googleapis.com/auth/spreadsheets';

/** The key file as downloaded from Google Cloud, either as JSON text or base64 of it. */
export function parseServiceAccount(raw: string): ServiceAccount {
  const text = raw.trim();
  const json = text.startsWith('{') ? text : new TextDecoder().decode(fromBase64(text));
  return ServiceAccount.parse(JSON.parse(json));
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/\s+/g, ''));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

export function base64url(bytes: Uint8Array | string): string {
  const data = typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes;
  let binary = '';
  for (const b of data) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function signingKey(pem: string): Promise<CryptoKey> {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\\n/g, '')
    .replace(/\s+/g, '');
  return crypto.subtle.importKey(
    'pkcs8',
    fromBase64(body),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
}

/** The signed assertion Google's token endpoint takes. Valid for an hour from `now`. */
export async function serviceAccountJwt(sa: ServiceAccount, now: Date): Promise<string> {
  const iat = Math.floor(now.getTime() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: SHEETS_SCOPE,
      aud: sa.token_uri,
      iat,
      exp: iat + 3600,
    }),
  );
  const input = `${header}.${claims}`;
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    await signingKey(sa.private_key),
    new TextEncoder().encode(input),
  );
  return `${input}.${base64url(new Uint8Array(signature))}`;
}

/** An access token for the Sheets API. */
export async function accessToken(
  sa: ServiceAccount,
  fetchFn: typeof fetch = fetch,
  now: Date = new Date(),
): Promise<string> {
  const res = await fetchFn(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: await serviceAccountJwt(sa, now),
    }).toString(),
  });
  if (!res.ok) throw new Error(`Google sign-in failed (${String(res.status)})`);
  const body = z.object({ access_token: z.string() }).parse(await res.json());
  return body.access_token;
}
