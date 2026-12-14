// A sync run, shared by Counter HQ (Node) and the sheets-sync edge function (Deno): read the
// seller's Google account and the outlets to write, write each one, and record how it went.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { googleClient } from './client.ts';
import { AccountsExport } from './accounts.ts';
import { OutletExport } from './layout.ts';
import { accessToken, GoogleAccountRow, GoogleError } from './oauth.ts';
import type { DashboardOutlet } from './dashboard.ts';
import { fetchHazri, HazriLink, type HazriAttendance } from './hazri.ts';
import { SheetJob, syncDashboard, syncOutlet } from './sync.ts';

export const ROOT_FOLDER = 'Counter cafés';

export interface RunOptions {
  /** One café ("Update now"); otherwise the outlets that are due. */
  orgId?: string;
  limit?: number;
  /** Who asks for the jobs: the owner's own session, so the database checks it's the owner. */
  asker?: SupabaseClient;
  /** Between outlets, to stay under Google's 60 writes a minute. */
  pauseMs?: number;
  fetch?: typeof fetch;
  now?: () => Date;
}

export interface RunResult {
  connected: boolean;
  synced: number;
  failed: number;
  error?: string;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** Whether the seller has connected Google, and as whom. Server only. */
export async function googleStatus(db: SupabaseClient): Promise<{ email: string } | null> {
  const got = await db.rpc('google_account_get');
  if (got.error) throw got.error;
  const row = GoogleAccountRow.nullable().parse(got.data);
  return row ? { email: row.email } : null;
}

export async function runSheets(db: SupabaseClient, opts: RunOptions = {}): Promise<RunResult> {
  const fetchFn = opts.fetch ?? fetch;
  const now = opts.now ?? (() => new Date());
  const got = await db.rpc('google_account_get');
  if (got.error) throw got.error;
  if (got.data === null) return { connected: false, synced: 0, failed: 0 };
  const account = GoogleAccountRow.parse(got.data);

  const asked = await (opts.asker ?? db).rpc('sheet_jobs', {
    p_limit: opts.limit ?? 25,
    ...(opts.orgId ? { p_org: opts.orgId } : {}),
  });
  if (asked.error) throw new Error(asked.error.message);
  const jobs = z.array(SheetJob).parse(asked.data);
  const counts: RunResult = { connected: true, synced: 0, failed: 0 };
  if (jobs.length === 0) return counts;

  let token: string;
  try {
    token = await accessToken(account, fetchFn);
  } catch (e) {
    const message = e instanceof GoogleError ? e.message : 'Couldn’t reach Google.';
    await db.from('outlet_sheets').upsert(
      jobs.map((j) => ({
        outlet_id: j.outlet_id,
        org_id: j.org_id,
        spreadsheet_id: j.spreadsheet_id,
        last_attempt_at: now().toISOString(),
        last_error: message,
      })),
    );
    return { ...counts, failed: jobs.length, error: message };
  }
  const google = googleClient(token, fetchFn);

  let root = account.rootFolderId;
  if (!root) {
    const made = await google.createFolder(ROOT_FOLDER, null);
    const saved = await db.rpc('google_account_set_root', { p_folder: made });
    if (saved.error) throw saved.error;
    root = made;
  }

  // Folders made in this run, so a café's second outlet goes in the same one.
  const folders = new Map<string, { folderId: string | null; sharedWith: string[] }>();
  // Each outlet's data, for the café's owner dashboard after its outlets.
  const exports = new Map<string, DashboardOutlet>();
  let busy = false;
  // Each café's Hazri attendance, read once per run (null: not linked, or Hazri didn't answer).
  const hazri = new Map<string, { link: HazriLink; data: HazriAttendance } | null>();
  const hazriFor = async (orgId: string, from: string, to: string) => {
    if (hazri.has(orgId)) return hazri.get(orgId) ?? null;
    let got: { link: HazriLink; data: HazriAttendance } | null = null;
    try {
      const linked = await db.rpc('hazri_link_get', { p_org: orgId });
      if (linked.error) throw linked.error;
      if (linked.data !== null) {
        const link = HazriLink.parse(linked.data);
        got = { link, data: await fetchHazri(link.key, from, to, fetchFn) };
      }
    } catch (e) {
      console.error('hazri', orgId, e instanceof Error ? e.message : e);
    }
    hazri.set(orgId, got);
    return got;
  };
  for (const [i, raw] of jobs.entries()) {
    if (i > 0) await pause(opts.pauseMs ?? 2500);
    const known = folders.get(raw.org_id);
    const job = known ? { ...raw, folder_id: known.folderId, shared_with: known.sharedWith } : raw;
    const started = now().toISOString();
    await db.from('outlet_sheets').upsert({
      outlet_id: job.outlet_id,
      org_id: job.org_id,
      spreadsheet_id: job.spreadsheet_id,
      last_attempt_at: started,
    });

    let result;
    try {
      const exported = await db.rpc('outlet_sheet_export', { p_outlet: job.outlet_id });
      if (exported.error) throw exported.error;
      const accounts = await db.rpc('outlet_accounts_export', { p_outlet: job.outlet_id });
      if (accounts.error) throw accounts.error;
      const data = OutletExport.parse(exported.data);
      const books = AccountsExport.parse(accounts.data);
      exports.set(job.outlet_id, { name: job.outlet_name, data, accounts: books });
      const att = await hazriFor(job.org_id, data.from, data.to);
      const shop = att?.link.outlets.find((o) => o.outletId === job.outlet_id);
      result = await syncOutlet(
        google,
        job,
        data,
        root,
        now(),
        books,
        att && shop
          ? { shopName: shop.shopName, days: att.data.days.filter((d) => d.shopId === shop.shopId) }
          : undefined,
      );
    } catch (e) {
      console.error('sheets', job.outlet_id, e);
      result = {
        folderId: job.folder_id,
        sharedWith: job.shared_with,
        spreadsheetId: job.spreadsheet_id,
        accountsSpreadsheetId: job.accounts_spreadsheet_id,
        error: 'Couldn’t update the sheet. It will try again next hour.',
        busy: false,
      };
    }

    folders.set(job.org_id, { folderId: result.folderId, sharedWith: result.sharedWith });
    if (result.folderId) {
      await db
        .from('org_sheets')
        .upsert({ org_id: job.org_id, folder_id: result.folderId, shared_with: result.sharedWith });
    } else if (job.folder_id) {
      await db.from('org_sheets').delete().eq('org_id', job.org_id);
    }
    await db
      .from('outlet_sheets')
      .update({
        spreadsheet_id: result.spreadsheetId,
        accounts_spreadsheet_id: result.accountsSpreadsheetId,
        last_error: result.error,
        ...(result.error ? {} : { last_synced_at: now().toISOString() }),
      })
      .eq('outlet_id', job.outlet_id);
    if (result.error) counts.failed += 1;
    else counts.synced += 1;
    if (result.busy) {
      busy = true;
      break;
    }
  }

  if (!busy) {
    for (const [orgId, folder] of folders) {
      if (!folder.folderId) continue;
      await pause(opts.pauseMs ?? 2500);
      const done = await writeDashboard(db, google, orgId, folder.folderId, jobs, exports, now());
      if (done.busy) break;
    }
  }
  return counts;
}

/** One caf�'s owner dashboard, from every selling outlet (those not in this run are fetched). */
async function writeDashboard(
  db: SupabaseClient,
  google: ReturnType<typeof googleClient>,
  orgId: string,
  folderId: string,
  jobs: SheetJob[],
  exports: Map<string, DashboardOutlet>,
  now: Date,
): Promise<{ busy: boolean }> {
  try {
    const [outlets, sheet] = await Promise.all([
      db
        .from('outlets')
        .select('id, name')
        .eq('org_id', orgId)
        .eq('is_active', true)
        .eq('is_store', false)
        .order('name')
        .limit(100),
      db.from('org_sheets').select('dashboard_spreadsheet_id').eq('org_id', orgId).maybeSingle(),
    ]);
    if (outlets.error) throw outlets.error;
    if (sheet.error) throw sheet.error;
    const all: DashboardOutlet[] = [];
    for (const o of z.array(z.object({ id: z.string(), name: z.string() })).parse(outlets.data)) {
      let got = exports.get(o.id);
      if (!got) {
        const exported = await db.rpc('outlet_sheet_export', { p_outlet: o.id });
        if (exported.error) throw exported.error;
        const accounts = await db.rpc('outlet_accounts_export', { p_outlet: o.id });
        if (accounts.error) throw accounts.error;
        got = {
          name: o.name,
          data: OutletExport.parse(exported.data),
          accounts: AccountsExport.parse(accounts.data),
        };
      }
      all.push(got);
    }
    const orgName = jobs.find((j) => j.org_id === orgId)?.org_name ?? '';
    const had =
      z.object({ dashboard_spreadsheet_id: z.string().nullable() }).nullable().parse(sheet.data)
        ?.dashboard_spreadsheet_id ?? null;
    const done = await syncDashboard(google, { org_name: orgName }, folderId, had, all, now);
    if (done.spreadsheetId !== had) {
      await db
        .from('org_sheets')
        .update({ dashboard_spreadsheet_id: done.spreadsheetId })
        .eq('org_id', orgId);
    }
    if (done.error) console.error('sheets dashboard', orgId, done.error);
    return { busy: done.busy };
  } catch (e) {
    console.error('sheets dashboard', orgId, e);
    return { busy: false };
  }
}
