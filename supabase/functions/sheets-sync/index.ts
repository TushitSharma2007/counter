// Google Sheets (docs/PARITY_PLAN.md §8): a folder per café in the seller's Google Drive, a sheet
// per outlet, rewritten every hour. The seller connects Google once in Counter HQ; the account is
// kept in the database, where only the service role reaches it.
//   GET            whether Google is connected (for the owner's screen).
//   POST {}        the hourly run (GitHub Actions): outlets not written in 50 minutes, new ones
//                  first. Public on purpose: it only ever rewrites each café's own sheets.
//   POST {orgId}   the owner's "Update now" (their session), at most once a minute.
import { createClient } from '@supabase/supabase-js';
import { googleStatus, runSheets } from '../../../packages/sheets/src/index.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const noSession = { persistSession: false, autoRefreshToken: false };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const db = createClient(url, serviceKey, { auth: noSession });
  try {
    if (req.method === 'GET') return reply({ connected: (await googleStatus(db)) !== null });
    if (req.method !== 'POST') return reply({ error: 'GET or POST' }, 405);

    const body = (await req.json().catch(() => ({}))) as { orgId?: unknown };
    // About 4 seconds an outlet: 20 fit well inside the function's time limit.
    if (body.orgId === undefined) return reply(await runSheets(db, { limit: 20 }));

    const authorization = req.headers.get('Authorization') ?? '';
    if (typeof body.orgId !== 'string' || !/^Bearer .+/.test(authorization)) {
      return reply({ error: 'Sign in as the owner' }, 401);
    }
    const asker = createClient(url, anonKey, {
      auth: noSession,
      global: { headers: { Authorization: authorization } },
    });
    const result = await runSheets(db, { orgId: body.orgId, asker, limit: 20 });
    if (!result.connected) return reply({ error: 'Google Sheets isn’t switched on yet.' }, 503);
    if (result.error) return reply({ error: result.error }, 502);
    return reply({ ok: true, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // The database's own words: not the owner, locked, or updated a moment ago.
    const known = /owner|locked|moment ago/i.test(message);
    if (!known) console.error('sheets-sync', e);
    return reply({ error: known ? message : 'Couldn’t update the sheets' }, known ? 403 : 500);
  }
});
