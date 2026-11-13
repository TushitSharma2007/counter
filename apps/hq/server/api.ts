// Counter HQ's local API. Runs inside the Vite server on the seller's PC (127.0.0.1 only) and holds
// the Supabase secret key; the page in the browser only ever talks to this, never to Supabase.
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  addOutlet,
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
import { ZodError } from 'zod';

export interface HqConfig extends AdminConfig {
  /** Where café owners sign in; set-up links land on its /welcome page. */
  posUrl: string;
  /** Shown in the page header, so it's always clear which database this is. */
  label: string;
  port: number;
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

export function hqApi(config: HqConfig) {
  const db = createAdminDb(config);
  const allowedHosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);

  return async (req: IncomingMessage, res: ServerResponse, next: () => void): Promise<void> => {
    const url = new URL(req.url ?? '/', 'http://hq.local');
    if (!url.pathname.startsWith('/api/')) {
      next();
      return;
    }
    // Another site in the browser can't reach this: wrong Host (DNS rebinding) or no custom
    // header (a cross-site request would need a preflight, which this never answers).
    const origin = req.headers.origin;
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
      if (parts[0] !== 'cafes') {
        send(res, 404, { message: 'Not found' });
        return;
      }
      const [, id, sub, subId] = parts;

      if (!id) {
        if (method === 'GET') send(res, 200, await listCafes(db));
        else if (method === 'POST')
          send(res, 200, await createCafe(db, (await readJson(req)) as CreateCafe, config.posUrl));
        else send(res, 405, { message: 'Method not allowed' });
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
        send(res, 200, { id: await addOutlet(db, id, (await readJson(req)) as OutletDraft) });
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
        send(res, 200, await ownerSetupLink(db, id, config.posUrl));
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
