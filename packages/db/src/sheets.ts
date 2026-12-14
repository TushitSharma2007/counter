// The owner's Google Sheets: Counter makes a folder for the café in the seller's Google Drive
// (shared with the owners as editors) and a sheet per outlet, updated every hour by the
// sheets-sync edge function. Here: where they are, how the last update went, and "Update now".
import { FunctionsHttpError } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Db } from './client.ts';
import type { CafeSheets } from './contracts/hq.ts';

export type OutletSheets = CafeSheets;

export async function fetchOutletSheets(db: Db, orgId: string): Promise<OutletSheets> {
  const [outlets, sheets, folder] = await Promise.all([
    db
      .from('outlets')
      .select('id, name')
      .eq('org_id', orgId)
      .eq('is_active', true)
      .eq('is_store', false)
      .order('name')
      .limit(100),
    db
      .from('outlet_sheets')
      .select('outlet_id, spreadsheet_id, accounts_spreadsheet_id, last_synced_at, last_error')
      .eq('org_id', orgId)
      .limit(100),
    db
      .from('org_sheets')
      .select('folder_id, shared_with, dashboard_spreadsheet_id')
      .eq('org_id', orgId)
      .maybeSingle(),
  ]);
  for (const r of [outlets, sheets, folder]) if (r.error) throw r.error;
  const byOutlet = new Map((sheets.data ?? []).map((s) => [s.outlet_id, s]));
  return {
    folderUrl: folder.data
      ? `https://drive.google.com/drive/folders/${folder.data.folder_id}`
      : null,
    dashboardUrl: folder.data?.dashboard_spreadsheet_id
      ? `https://docs.google.com/spreadsheets/d/${folder.data.dashboard_spreadsheet_id}/edit`
      : null,
    sharedWith: folder.data?.shared_with ?? [],
    outlets: (outlets.data ?? []).map((o) => {
      const s = byOutlet.get(o.id);
      return {
        outletId: o.id,
        name: o.name,
        url: s?.spreadsheet_id
          ? `https://docs.google.com/spreadsheets/d/${s.spreadsheet_id}/edit`
          : null,
        accountsUrl: s?.accounts_spreadsheet_id
          ? `https://docs.google.com/spreadsheets/d/${s.accounts_spreadsheet_id}/edit`
          : null,
        lastSyncedAt: s?.last_synced_at ?? null,
        lastError: s?.last_error ?? null,
      };
    }),
  };
}

/** Whether the seller has connected Google, so sheets are being made. */
export async function fetchSheetsConnected(db: Db): Promise<boolean> {
  const invoked = await db.functions.invoke<unknown>('sheets-sync', { method: 'GET' });
  if (invoked.error) throw new Error('Couldn’t reach the server');
  return z.object({ connected: z.boolean() }).parse(invoked.data).connected;
}

/** Updates every outlet's sheet now. Throws with the reason in words when it can't. */
export async function updateSheetsNow(db: Db, orgId: string): Promise<void> {
  const invoked = await db.functions.invoke<unknown>('sheets-sync', { body: { orgId } });
  let body: unknown = invoked.data;
  if (invoked.error instanceof FunctionsHttpError) {
    body = await (invoked.error.context as Response).json().catch(() => null);
  } else if (invoked.error) {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  const parsed = z
    .object({ ok: z.literal(true), failed: z.number() })
    .or(z.object({ error: z.string() }))
    .safeParse(body);
  if (!parsed.success) throw new Error('Couldn’t update the sheets');
  if ('error' in parsed.data) throw new Error(parsed.data.error);
  if (parsed.data.failed > 0) throw new Error('Some sheets didn’t update. See each outlet.');
}
