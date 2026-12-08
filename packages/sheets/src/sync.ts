// One outlet's sheet: make the café's folder and the outlet's sheet if they don't exist yet, share
// the folder with the café's owners, then rewrite Counter's tabs.
import { z } from 'zod';
import type { GoogleClient, Tab, TabInfo } from './client.ts';
import { type OutletExport, outletTabs } from './layout.ts';
import { GoogleError } from './oauth.ts';

export const SheetJob = z.object({
  org_id: z.string(),
  org_name: z.string(),
  customer_code: z.string().nullable(),
  outlet_id: z.string(),
  outlet_name: z.string(),
  outlet_code: z.string(),
  spreadsheet_id: z.string().nullable(),
  folder_id: z.string().nullable(),
  shared_with: z.array(z.string()),
  owner_emails: z.array(z.string()),
});
export type SheetJob = z.infer<typeof SheetJob>;

/** What changed, for the caller to save, whether or not the sync got to the end. */
export interface SyncResult {
  folderId: string | null;
  sharedWith: string[];
  spreadsheetId: string | null;
  error: string | null;
  /** Google asked us to slow down: stop this run. */
  busy: boolean;
}

export const folderName = (job: Pick<SheetJob, 'org_name' | 'customer_code'>) =>
  job.customer_code ? `${job.org_name} (${job.customer_code})` : job.org_name;
export const sheetName = (job: Pick<SheetJob, 'org_name' | 'outlet_name'>) =>
  `${job.org_name} · ${job.outlet_name}`;

const SHARE_MESSAGE =
  'Your café’s sales, day close, stock and expenses, kept up to date by Counter every hour. One sheet per outlet.';

/** Adds missing tabs where they belong and drops Google's empty first tab from a new sheet. */
async function ensureTabs(
  google: GoogleClient,
  id: string,
  tabs: Tab[],
  fresh: boolean,
): Promise<TabInfo[]> {
  const have = await google.tabs(id);
  const titles = new Set(have.map((t) => t.title));
  const add: { title: string; index: number; table: boolean }[] = [];
  tabs.forEach((t, index) => {
    if (!titles.has(t.title)) add.push({ title: t.title, index, table: t.table });
  });
  // A sheet made just now has one blank tab ("Sheet1"); ours replace it.
  const remove = fresh
    ? have.filter((t) => !tabs.some((x) => x.title === t.title)).map((t) => t.sheetId)
    : [];
  const added = await google.addTabs(id, add, remove);
  return [...have.filter((t) => !remove.includes(t.sheetId)), ...added];
}

export async function syncOutlet(
  google: GoogleClient,
  job: SheetJob,
  data: OutletExport,
  rootFolderId: string,
  now: Date,
): Promise<SyncResult> {
  const result: SyncResult = {
    folderId: job.folder_id,
    sharedWith: [...job.shared_with],
    spreadsheetId: job.spreadsheet_id,
    error: null,
    busy: false,
  };
  // What a "not found" would mean: the folder went missing, or the sheet did.
  let stage: 'folder' | 'sheet' = 'folder';
  try {
    result.folderId ??= await google.createFolder(folderName(job), rootFolderId);
    const folderId = result.folderId;

    for (const email of job.owner_emails) {
      if (result.sharedWith.includes(email)) continue;
      await google.share(folderId, email, SHARE_MESSAGE);
      result.sharedWith.push(email);
    }

    stage = result.spreadsheetId ? 'sheet' : 'folder';
    let fresh = false;
    if (!result.spreadsheetId) {
      result.spreadsheetId = await google.createSpreadsheet(sheetName(job), folderId);
      fresh = true;
    }
    stage = 'sheet';
    const tabs = outletTabs(data, now);
    const info = await ensureTabs(google, result.spreadsheetId, tabs, fresh);
    await google.write(result.spreadsheetId, tabs, info);
  } catch (e) {
    if (e instanceof GoogleError) {
      result.error = e.message;
      result.busy = e.status === 429;
      // Deleted in Drive: forget it, and the next run makes a new one.
      if (e.status === 404 && stage === 'sheet') result.spreadsheetId = null;
      if (e.status === 404 && stage === 'folder') {
        result.folderId = null;
        result.sharedWith = [];
        result.spreadsheetId = null;
        result.error = 'The café’s folder was deleted. Counter makes a new one next hour.';
      }
    } else {
      console.error('sheets', job.outlet_id, e);
      result.error = 'Couldn’t update the sheet. It will try again next hour.';
    }
  }
  return result;
}
