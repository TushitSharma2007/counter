// Google Sheets sync (docs/PARITY_PLAN.md §6). Counter writes each café's sales, day closes, stock
// and expenses into a Google Sheet the owner shares with our service account.
//   GET                 the service account's email, for the owner to share their sheet with.
//   POST {}             the hourly run (GitHub Actions): every linked sheet not tried in 50 minutes.
//                       Public on purpose: it only ever rewrites a sheet with the café's own data.
//   POST {orgId}        the owner's "Update now" (their session), at most once a minute.
// Secret: GOOGLE_SERVICE_ACCOUNT_JSON, the key file (JSON text or base64 of it).
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  accessToken,
  parseServiceAccount,
  type ServiceAccount,
  SheetExport,
  SheetsError,
  sheetsClient,
  syncSheet,
} from '../../../packages/sheets/src/index.ts';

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

function account(): ServiceAccount | null {
  const raw = Deno.env.get('GOOGLE_SERVICE_ACCOUNT_JSON');
  if (!raw) return null;
  try {
    return parseServiceAccount(raw);
  } catch {
    console.error('sheets-sync: GOOGLE_SERVICE_ACCOUNT_JSON is not a service account key');
    return null;
  }
}
const sa = account();

// Google's tokens last an hour; reuse one while this instance lives.
let token: { value: string; until: number } | null = null;
async function googleToken(key: ServiceAccount): Promise<string> {
  if (token && token.until > Date.now()) return token.value;
  token = { value: await accessToken(key), until: Date.now() + 50 * 60_000 };
  return token.value;
}

const NOT_SET_UP = 'Google Sheets isn’t set up on the server yet.';

/** Syncs one café's sheet with data read through `reader`, and records how it went. */
async function syncOne(
  db: SupabaseClient,
  reader: SupabaseClient,
  orgId: string,
  spreadsheetId: string,
): Promise<string | null> {
  const started = new Date();
  await db
    .from('sheet_links')
    .update({ last_attempt_at: started.toISOString() })
    .eq('org_id', orgId);
  let error: string | null = null;
  try {
    if (!sa) throw new SheetsError(NOT_SET_UP, 503);
    const { data, error: rpcError } = await reader.rpc('sheet_export', { p_org: orgId });
    if (rpcError) throw rpcError;
    const client = sheetsClient(await googleToken(sa), sa.client_email);
    await syncSheet(client, spreadsheetId, SheetExport.parse(data), started);
  } catch (e) {
    if (e instanceof SheetsError) error = e.message;
    else {
      console.error('sheets-sync', orgId, e);
      error = 'Couldn’t update the sheet. It will try again next hour.';
    }
  }
  await db
    .from('sheet_links')
    .update({
      last_error: error,
      ...(error ? {} : { last_synced_at: new Date().toISOString() }),
    })
    .eq('org_id', orgId);
  return error;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The hourly run. A pause between cafés keeps us under Google's 60 writes a minute. */
async function run(db: SupabaseClient) {
  const counts = { synced: 0, failed: 0 };
  const { data, error } = await db.rpc('sheet_due_orgs', { p_limit: 20 });
  if (error) throw error;
  const due = data as { org_id: string; spreadsheet_id: string }[];
  for (const [i, link] of due.entries()) {
    if (i > 0) await pause(1500);
    const failed = await syncOne(db, db, link.org_id, link.spreadsheet_id);
    counts[failed ? 'failed' : 'synced'] += 1;
  }
  return counts;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method === 'GET') return reply({ serviceAccountEmail: sa?.client_email ?? null });
  if (req.method !== 'POST') return reply({ error: 'GET or POST' }, 405);

  const db = createClient(url, serviceKey, { auth: noSession });
  const body = (await req.json().catch(() => ({}))) as { orgId?: unknown };
  try {
    if (body.orgId === undefined) return reply(await run(db));

    const authorization = req.headers.get('Authorization') ?? '';
    if (typeof body.orgId !== 'string' || !/^Bearer .+/.test(authorization)) {
      return reply({ error: 'Sign in as the owner' }, 401);
    }
    const asUser = createClient(url, anonKey, {
      auth: noSession,
      global: { headers: { Authorization: authorization } },
    });
    // RLS: only the owner sees their link, so this is also the permission check.
    const { data: link } = await asUser
      .from('sheet_links')
      .select('spreadsheet_id, last_attempt_at')
      .eq('org_id', body.orgId)
      .maybeSingle();
    if (!link) return reply({ error: 'Only the owner can update the sheet' }, 403);
    const last = link.last_attempt_at ? Date.parse(link.last_attempt_at as string) : 0;
    if (Date.now() - last < 60_000) {
      return reply({ error: 'Updated a moment ago. Try again in a minute.' }, 429);
    }
    const error = await syncOne(db, asUser, body.orgId, link.spreadsheet_id as string);
    return reply(error ? { error } : { ok: true }, error ? 502 : 200);
  } catch (e) {
    console.error('sheets-sync', e);
    return reply({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
