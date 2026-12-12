// Keeps the customer signed in on iPhone (LOYALTY_SPEC §4). Safari deletes what a page stores
// itself after 7 days without a visit, and an NFC tap opens Safari, not the installed app; a
// cookie set by our own server survives both. The cookie holds only the refresh token. The page
// refreshes the session with Supabase itself, from the customer's own address: refreshing here
// would send every customer through Cloudflare's few addresses and hit Supabase's per-address
// limit (150 refreshes in 5 minutes).
//
//   GET    /session   → { refreshToken } or 204
//   POST   /session   { refreshToken } → 204, cookie set for 400 days
//   DELETE /session   → 204, cookie cleared
//
// Same-origin only: another site can neither read it nor set it.

const COOKIE = 'imprint_rt';
const MAX_AGE = 400 * 24 * 60 * 60;

function cookieFrom(req: Request): string | null {
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name === COOKIE) return decodeURIComponent(rest.join('='));
  }
  return null;
}

function setCookie(value: string, maxAge: number, secure: boolean): string {
  return [
    `${COOKIE}=${encodeURIComponent(value)}`,
    'Path=/session',
    `Max-Age=${String(maxAge)}`,
    'HttpOnly',
    'SameSite=Strict',
    ...(secure ? ['Secure'] : []),
  ].join('; ');
}

const noStore = { 'Cache-Control': 'no-store' };

/** The /session endpoint, or null for any other path. */
export async function handleSession(req: Request): Promise<Response | null> {
  const url = new URL(req.url);
  if (url.pathname !== '/session') return null;
  const secure = url.protocol === 'https:';

  if (req.method !== 'GET') {
    // Browsers send Origin on every POST and DELETE; a request from another site is refused.
    if (req.headers.get('origin') !== url.origin) {
      return new Response('Wrong origin', { status: 403, headers: noStore });
    }
  }

  if (req.method === 'GET') {
    const refreshToken = cookieFrom(req);
    return refreshToken
      ? Response.json({ refreshToken }, { headers: noStore })
      : new Response(null, { status: 204, headers: noStore });
  }
  if (req.method === 'POST') {
    const body = (await req.json().catch(() => null)) as { refreshToken?: unknown } | null;
    const token = body?.refreshToken;
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{8,200}$/.test(token)) {
      return new Response('Bad token', { status: 400, headers: noStore });
    }
    return new Response(null, {
      status: 204,
      headers: { ...noStore, 'Set-Cookie': setCookie(token, MAX_AGE, secure) },
    });
  }
  if (req.method === 'DELETE') {
    return new Response(null, {
      status: 204,
      headers: { ...noStore, 'Set-Cookie': setCookie('', 0, secure) },
    });
  }
  return new Response('Method not allowed', { status: 405, headers: noStore });
}
