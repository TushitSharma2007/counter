// A tiny Supabase client for the loyalty card page (CLAUDE.md §8: first route ≤ 120 KB gzipped;
// supabase-js alone would use a third of that). Plain fetch: quick-start sign-in, token refresh,
// RPC calls and edge functions. Imported as `@repo/db/lite`; nothing here pulls in supabase-js.

export interface LiteSession {
  accessToken: string;
  refreshToken: string;
  /** Seconds since the epoch. */
  expiresAt: number;
  userId: string;
}

export interface LiteConfig {
  url: string;
  publishableKey: string;
  /** Where the session is kept in this browser. */
  storageKey?: string;
  /**
   * Keep only the refresh token, in a cookie our own server sets (the loyalty site's /session):
   * Safari keeps it past 7 days without a visit, where it deletes localStorage. The session
   * itself then lives in memory, and the first call each visit restores it from the cookie.
   */
  cookieSession?: string;
}

/** A request the server refused, with words to show (never a raw code). */
export class LiteError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
  }
}

interface AuthReply {
  access_token: string;
  refresh_token: string;
  expires_at?: number;
  expires_in: number;
  user: { id: string };
}

export function createLite(config: LiteConfig) {
  const base = config.url.replace(/\/$/, '');
  const storageKey = config.storageKey ?? 'imprint.session';
  let refreshing: Promise<LiteSession> | null = null;

  let memory: LiteSession | null = null;
  // Cookie mode: undefined until the cookie has been read once this visit.
  let restoring: Promise<LiteSession | null> | undefined;
  const keep = (s: LiteSession | null) => {
    if (!config.cookieSession) return;
    void fetch(config.cookieSession, {
      method: s ? 'POST' : 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      ...(s ? { body: JSON.stringify({ refreshToken: s.refreshToken }) } : {}),
    }).catch(() => undefined);
  };

  const read = (): LiteSession | null => {
    if (config.cookieSession) return memory;
    try {
      const raw = localStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as LiteSession) : null;
    } catch {
      return null;
    }
  };
  const write = (s: LiteSession | null) => {
    if (config.cookieSession) {
      memory = s;
      keep(s);
      return;
    }
    try {
      if (s) localStorage.setItem(storageKey, JSON.stringify(s));
      else localStorage.removeItem(storageKey);
    } catch {
      // Private mode: the session lasts as long as the page.
    }
  };
  const fromReply = (r: AuthReply): LiteSession => ({
    accessToken: r.access_token,
    refreshToken: r.refresh_token,
    expiresAt: r.expires_at ?? Math.floor(Date.now() / 1000) + r.expires_in,
    userId: r.user.id,
  });

  async function request<T>(
    path: string,
    { token, method, body }: { token?: string; method: string; body: string },
  ): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, {
        method,
        body,
        headers: {
          apikey: config.publishableKey,
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch {
      throw new LiteError(
        'You seem to be offline. Check your internet and try again.',
        'offline',
        0,
      );
    }
    const text = await res.text();
    const data: unknown = text ? JSON.parse(text) : null;
    if (!res.ok) {
      const b = (typeof data === 'object' && data !== null ? data : {}) as {
        message?: string;
        msg?: string;
        code?: string;
        error?: string;
      };
      throw new LiteError(
        b.message ?? b.msg ?? 'Something went wrong. Try again.',
        b.code ?? b.error ?? 'error',
        res.status,
      );
    }
    return data as T;
  }

  async function refresh(s: LiteSession): Promise<LiteSession> {
    const r = await request<AuthReply>('/auth/v1/token?grant_type=refresh_token', {
      method: 'POST',
      body: JSON.stringify({ refresh_token: s.refreshToken }),
    });
    const next = fromReply(r);
    write(next);
    return next;
  }

  /** Cookie mode, once a visit: the refresh token from the cookie, swapped for a fresh session. */
  function restore(): Promise<LiteSession | null> {
    const from = config.cookieSession ?? '';
    restoring ??= fetch(from, { headers: { 'Cache-Control': 'no-store' } })
      .then(async (res) => {
        if (res.status !== 200) return null;
        const { refreshToken } = (await res.json()) as { refreshToken: string };
        return refresh({ accessToken: '', refreshToken, expiresAt: 0, userId: '' });
      })
      .catch((e: unknown) => {
        // A refresh token the server no longer knows: start over. Offline: try again next call.
        if (e instanceof LiteError && e.status >= 400 && e.status < 500) {
          write(null);
          return null;
        }
        restoring = undefined;
        throw e;
      });
    return restoring;
  }

  /** The current session, refreshed if it is about to expire; null when never signed in. */
  async function session(): Promise<LiteSession | null> {
    if (config.cookieSession && !memory) return restore();
    const s = read();
    if (!s) return null;
    if (s.expiresAt - 60 > Date.now() / 1000) return s;
    refreshing ??= refresh(s).finally(() => {
      refreshing = null;
    });
    try {
      return await refreshing;
    } catch (e) {
      // A refresh token the server no longer knows: start over.
      if (e instanceof LiteError && e.status >= 400 && e.status < 500) write(null);
      throw e;
    }
  }

  return {
    session,
    /** Signed in, starting a quick-start (anonymous) account the first time. */
    async ensureSession(): Promise<LiteSession> {
      const s = await session();
      if (s) return s;
      const r = await request<AuthReply>('/auth/v1/signup', { method: 'POST', body: '{}' });
      const next = fromReply(r);
      write(next);
      return next;
    },
    async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
      const s = await session().catch(() => null);
      return request<T>(`/rest/v1/rpc/${name}`, {
        method: 'POST',
        body: JSON.stringify(args),
        ...(s ? { token: s.accessToken } : {}),
      });
    },
    async fn<T>(name: string, body: Record<string, unknown>): Promise<T> {
      const s = await session().catch(() => null);
      return request<T>(`/functions/v1/${name}`, {
        method: 'POST',
        body: JSON.stringify(body),
        ...(s ? { token: s.accessToken } : {}),
      });
    },
    signOut() {
      write(null);
    },
  };
}

export type Lite = ReturnType<typeof createLite>;
