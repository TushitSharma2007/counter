// Counter HQ's local API. Runs inside the Vite server on the seller's PC (127.0.0.1 only) and holds
// the Supabase secret key; the page in the browser only ever talks to this, never to Supabase.
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  addOutlet,
  cafeHazri,
  cafeHazriKey,
  cafeSheets,
  removeCafeHazri,
  saveCafeHazri,
  type HazriSave,
  createAdminDb,
  createCafe,
  deletePeriod,
  getCafe,
  HqError,
  listCafes,
  ownerSetupLink,
  savePeriod,
  updateCafe,
  type AdminConfig,
  type CreateCafe,
  type OutletDraft,
  type PeriodInput,
  type UpdateCafe,
} from '@repo/db/admin';
import {
  accessToken,
  authUrl,
  exchangeCode,
  fetchHazri,
  HazriError,
  GoogleAccountRow,
  googleStatus,
  pkce,
  revokeToken,
  runSheets,
} from '@repo/sheets';
import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';

export interface HqConfig extends AdminConfig {
  /** Where café owners sign in; set-up links land on its /welcome page. */
  posUrl: string;
  /** The Imprint site; loyalty-only cafés' set-up links land on its /merchant/welcome page. */
  loyaltyUrl: string;
  /** Shown in the page header, so it's always clear which database this is. */
  label: string;
  port: number;
  /** Google sign-in for the sheets; null until HQ_GOOGLE_CLIENT_ID/SECRET are set. */
  google: { clientId: string; clientSecret: string } | null;
}

/** Only requests from this PC's own page get an answer. */
export const HQ_HEADER = 'x-counter-hq';

function send(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body ?? null));
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > 256_000) throw new HqError('That request is too big.');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? (JSON.parse(text) as unknown) : null;
}

function redirect(res: ServerResponse, to: string): void {
  res.statusCode = 302;
  res.setHeader('Location', to);
  res.setHeader('Cache-Control', 'no-store');
  res.end();
}

export function hqApi(config: HqConfig) {
  const db = createAdminDb(config);
  const allowedHosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
  const redirectUri = `http://127.0.0.1:${config.port}/api/google/callback`;
  // Google sign-ins in progress: state -> PKCE verifier, for 10 minutes.
  const pending = new Map<string, { verifier: string; until: number }>();

  /** Makes or updates a café's sheets now, if Google is connected. Never throws. */
  const sheetsFor = (orgId: string) =>
    runSheets(db, { orgId, pauseMs: 1500 }).catch((e: unknown) => {
      console.error('[hq] sheets', e);
      return null;
    });

  const google = async (req: IncomingMessage, res: ServerResponse, url: URL, action?: string) => {
    const method = req.method ?? 'GET';
    if (!action && method === 'GET') {
      const status = await googleStatus(db);
      send(res, 200, { configured: config.google !== null, email: status?.email ?? null });
      return;
    }
    if (action === 'connect' && method === 'POST') {
      if (!config.google)
        throw new HqError(
          'Add HQ_GOOGLE_CLIENT_ID and HQ_GOOGLE_CLIENT_SECRET to apps/hq/.env.local first.',
        );
      const { verifier, challenge } = await pkce();
      const state = randomUUID();
      pending.set(state, { verifier, until: Date.now() + 10 * 60_000 });
      send(res, 200, {
        url: authUrl({ clientId: config.google.clientId, redirectUri, state, challenge }),
      });
      return;
    }
    if (action === 'callback' && method === 'GET') {
      const state = url.searchParams.get('state') ?? '';
      const code = url.searchParams.get('code');
      const started = pending.get(state);
      pending.delete(state);
      if (!config.google || !started || started.until < Date.now() || !code) {
        redirect(res, '/?google=failed');
        return;
      }
      const got = await exchangeCode({
        clientId: config.google.clientId,
        clientSecret: config.google.clientSecret,
        code,
        verifier: started.verifier,
        redirectUri,
      });
      const { error } = await db.rpc('google_account_save', {
        p: {
          email: got.email,
          clientId: config.google.clientId,
          clientSecret: config.google.clientSecret,
          refreshToken: got.refreshToken,
        },
      });
      if (error) throw error;
      redirect(res, '/?google=connected');
      return;
    }
    if (action === 'disconnect' && method === 'POST') {
      const { data, error } = await db.rpc('google_account_get');
      if (error) throw error;
      const account = GoogleAccountRow.nullable().parse(data);
      if (account) await revokeToken(await accessToken(account).catch(() => account.refreshToken));
      const forgot = await db.rpc('google_account_forget');
      if (forgot.error) throw forgot.error;
      send(res, 200, { ok: true });
      return;
    }
    send(res, 404, { message: 'Not found' });
  };

  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://hq.local');
    if (!url.pathname.startsWith('/api/')) {
      next();
      return;
    }
    // Another site in the browser can't reach this: wrong Host (DNS rebinding) or no custom
    // header (a cross-site request would need a preflight, which this never answers).
    const origin = req.headers.origin;
    if (url.pathname === '/api/google/callback' && allowedHosts.has(req.headers.host ?? '')) {
      try {
        await google(req, res, url, 'callback');
      } catch (error) {
        console.error('[hq] google', error);
        redirect(res, '/?google=failed');
      }
      return;
    }
    if (
      !allowedHosts.has(req.headers.host ?? '') ||
      req.headers[HQ_HEADER] !== '1' ||
      (origin !== undefined && !allowedHosts.has(origin.replace(/^https?:\/\//, '')))
    ) {
      send(res, 403, { message: 'Counter HQ only answers its own page on this PC.' });
      return;
    }

    const parts = url.pathname.split('/').filter(Boolean).slice(1); // after "api"
    const method = req.method ?? 'GET';
    try {
      if (parts[0] === 'info' && method === 'GET') {
        send(res, 200, { label: config.label, posUrl: config.posUrl });
        return;
      }
      if (parts[0] === 'google') {
        await google(req, res, url, parts[1]);
        return;
      }
      if (parts[0] !== 'cafes') {
        send(res, 404, { message: 'Not found' });
        return;
      }
      const [, id, sub, subId] = parts;

      if (!id) {
        if (method === 'GET') send(res, 200, await listCafes(db));
        else if (method === 'POST') {
          const made = await createCafe(db, (await readJson(req)) as CreateCafe, {
            pos: config.posUrl,
            loyalty: config.loyaltyUrl,
          });
          void sheetsFor(made.id);
          send(res, 200, made);
        } else send(res, 405, { message: 'Method not allowed' });
        return;
      }
      if (!/^[0-9a-f-]{36}$/.test(id)) {
        send(res, 404, { message: 'No such café' });
        return;
      }

      if (!sub) {
        if (method === 'GET') {
          const cafe = await getCafe(db, id);
          if (cafe) send(res, 200, cafe);
          else send(res, 404, { message: 'No such café' });
        } else if (method === 'PATCH') {
          await updateCafe(db, id, (await readJson(req)) as UpdateCafe);
          send(res, 200, { ok: true });
        } else send(res, 405, { message: 'Method not allowed' });
        return;
      }
      if (sub === 'outlets' && method === 'POST') {
        const outletId = await addOutlet(db, id, (await readJson(req)) as OutletDraft);
        void sheetsFor(id);
        send(res, 200, { id: outletId });
        return;
      }
      if (sub === 'hazri') {
        if (method === 'GET' && !subId) {
          send(res, 200, await cafeHazri(db, id));
        } else if (method === 'POST' && subId === 'shops') {
          // A pasted key, or the saved one: what Hazri says it belongs to, and its shops.
          const body = (await readJson(req)) as { key?: string };
          const pasted = body.key?.trim() ?? '';
          const key = pasted !== '' ? pasted : await cafeHazriKey(db, id);
          if (!key || !/^hzk_[0-9a-f]{48}$/.test(key)) {
            throw new HqError(
              'Paste the key from Hazri Settings, Connect to Counter. It starts with hzk_.',
            );
          }
          const today = new Date().toISOString().slice(0, 10);
          try {
            const got = await fetchHazri(key, today, today);
            send(res, 200, { hazriName: got.org.name, shops: got.shops });
          } catch (e) {
            throw new HqError(e instanceof HazriError ? e.message : 'Couldn’t read Hazri.');
          }
        } else if (method === 'PUT' && !subId) {
          await saveCafeHazri(db, id, (await readJson(req)) as HazriSave);
          void sheetsFor(id);
          send(res, 200, { ok: true });
        } else if (method === 'DELETE' && !subId) {
          await removeCafeHazri(db, id);
          send(res, 200, { ok: true });
        } else send(res, 405, { message: 'Method not allowed' });
        return;
      }
      if (sub === 'sheets' && method === 'GET') {
        send(res, 200, await cafeSheets(db, id));
        return;
      }
      if (sub === 'sheets' && method === 'POST') {
        const result = await runSheets(db, { orgId: id, pauseMs: 1500 });
        if (!result.connected) throw new HqError('Connect Google first (on the Cafés page).');
        send(res, 200, result);
        return;
      }
      if (sub === 'periods' && method === 'POST') {
        send(res, 200, { id: await savePeriod(db, id, (await readJson(req)) as PeriodInput) });
        return;
      }
      if (sub === 'periods' && subId && method === 'DELETE') {
        await deletePeriod(db, id, subId);
        send(res, 200, { ok: true });
        return;
      }
      if (sub === 'setup-link' && method === 'POST') {
        send(
          res,
          200,
          await ownerSetupLink(db, id, { pos: config.posUrl, loyalty: config.loyaltyUrl }),
        );
        return;
      }
      send(res, 404, { message: 'Not found' });
    } catch (error) {
      if (error instanceof HqError) send(res, 400, { message: error.message });
      else if (error instanceof ZodError)
        send(res, 400, { message: error.issues[0]?.message ?? 'Check the form' });
      else {
        console.error('[hq]', error);
        send(res, 500, { message: 'Something went wrong. The details are in the terminal.' });
      }
    }
  };
}
