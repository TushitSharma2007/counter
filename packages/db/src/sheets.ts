// The owner's Google Sheet: which sheet Counter keeps up to date, how the last update went, and
// "Update now". The writing itself happens in the sheets-sync edge function.
import { spreadsheetIdFrom } from '@repo/sheets';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Db } from './client.ts';

export interface SheetLink {
  spreadsheetId: string;
  url: string;
  lastAttemptAt: string | null;
  lastSyncedAt: string | null;
  lastError: string | null;
}

export const sheetUrl = (id: string) => `https://docs.google.com/spreadsheets/d/${id}/edit`;

export async function fetchSheetLink(db: Db, orgId: string): Promise<SheetLink | null> {
  const { data, error } = await db
    .from('sheet_links')
    .select('spreadsheet_id, last_attempt_at, last_synced_at, last_error')
    .eq('org_id', orgId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    spreadsheetId: data.spreadsheet_id,
    url: sheetUrl(data.spreadsheet_id),
    lastAttemptAt: data.last_attempt_at,
    lastSyncedAt: data.last_synced_at,
    lastError: data.last_error,
  };
}

/** Links a sheet (or swaps it for another), from its link or id. */
export async function saveSheetLink(db: Db, orgId: string, link: string): Promise<void> {
  const id = spreadsheetIdFrom(link);
  if (!id) throw new Error('Paste the link of the Google Sheet');
  const { data: auth } = await db.auth.getUser();
  const existing = await db.from('sheet_links').select('org_id').eq('org_id', orgId).maybeSingle();
  if (existing.error) throw existing.error;
  const { error } = existing.data
    ? await db.from('sheet_links').update({ spreadsheet_id: id }).eq('org_id', orgId)
    : await db
        .from('sheet_links')
        .insert({ org_id: orgId, spreadsheet_id: id, added_by: auth.user?.id ?? null });
  if (error) throw error;
}

export async function removeSheetLink(db: Db, orgId: string): Promise<void> {
  const { error } = await db.from('sheet_links').delete().eq('org_id', orgId);
  if (error) throw error;
}

/** The service account's email, to share the sheet with; null when the server isn't set up. */
export async function fetchSheetsAccount(db: Db): Promise<string | null> {
  const invoked = await db.functions.invoke<unknown>('sheets-sync', { method: 'GET' });
  if (invoked.error) throw new Error('Couldn’t reach the server');
  return z.object({ serviceAccountEmail: z.string().nullable() }).parse(invoked.data)
    .serviceAccountEmail;
}

/** Updates the sheet now. Throws with the reason in words when it can't. */
export async function syncSheetNow(db: Db, orgId: string): Promise<void> {
  const invoked = await db.functions.invoke<unknown>('sheets-sync', { body: { orgId } });
  let body: unknown = invoked.data;
  if (invoked.error instanceof FunctionsHttpError) {
    body = await (invoked.error.context as Response).json().catch(() => null);
  } else if (invoked.error) {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  const parsed = z
    .object({ ok: z.literal(true) })
    .or(z.object({ error: z.string() }))
    .safeParse(body);
  if (!parsed.success) throw new Error('Couldn’t update the sheet');
  if ('error' in parsed.data) throw new Error(parsed.data.error);
}
