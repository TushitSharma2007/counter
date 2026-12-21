// One outlet's sheet: make the café's folder and the outlet's sheet if they don't exist yet, share
// the folder with the café's owners, then rewrite Counter's tabs.
import { z } from 'zod';
import { type GoogleClient, type Tab, type TabInfo, tabRange } from './client.ts';
import { type AccountsExport, accountsSheet } from './accounts.ts';
import { dashboardTabs, type DashboardOutlet } from './dashboard.ts';
import { attendanceTab, type HazriDay, type ShopTimes } from './hazri.ts';
import { staffTab } from './staff.ts';
import { isKeptLayout, lateCloses, liveFrom, type Patch, planDayTable, readDay } from './keep.ts';
import { type OutletExport, outletSheet, planCash, type SheetPart, wholeTab } from './layout.ts';
import { GoogleError } from './oauth.ts';

export const SheetJob = z.object({
  org_id: z.string(),
  org_name: z.string(),
  customer_code: z.string().nullable(),
  outlet_id: z.string(),
  outlet_name: z.string(),
  outlet_code: z.string(),
  spreadsheet_id: z.string().nullable(),
  accounts_spreadsheet_id: z.string().nullable().default(null),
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
  accountsSpreadsheetId: string | null;
  error: string | null;
  /** Google asked us to slow down: stop this run. */
  busy: boolean;
}

export const folderName = (job: Pick<SheetJob, 'org_name' | 'customer_code'>) =>
  job.customer_code ? `${job.org_name} (${job.customer_code})` : job.org_name;
export const sheetName = (job: Pick<SheetJob, 'org_name' | 'outlet_name'>) =>
  `${job.org_name} · ${job.outlet_name}`;
export const accountsName = (job: Pick<SheetJob, 'org_name' | 'outlet_name'>) =>
  `${job.org_name} · ${job.outlet_name} · Accounts`;

export const dashboardName = (job: Pick<SheetJob, 'org_name'>) =>
  `${job.org_name} � Owner dashboard`;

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

/**
 * Writes a sheet's tabs. A new sheet, and tabs still in the old layout, get everything; otherwise
 * kept tables and Cash months change only from `from` on (and days the sheet is missing), so the
 * café's own changes to older days stay.
 */
export async function writeParts(
  google: GoogleClient,
  id: string,
  parts: SheetPart[],
  fresh: boolean,
  from: string,
  /** Older days to rewrite anyway, in the day-by-day tabs: their drawer closed late. */
  also: ReadonlySet<string> = new Set(),
): Promise<void> {
  const info = await ensureTabs(google, id, parts.map(wholeTab), fresh);
  const whole: Tab[] = [];
  const patches: Patch[] = [];
  const kept = fresh ? [] : parts.filter((p) => p.kind === 'kept');
  const cash = fresh ? [] : parts.filter((p) => p.kind === 'cash');
  const columns = await google.read(
    id,
    kept.map((p) => `${tabRange(p.table.title)}!A1:A`),
  );
  const heads = await google.read(
    id,
    cash.flatMap((p) => [`${tabRange(p.tab.title)}!1:2`, `${tabRange(p.tab.title)}!A22`]),
    true,
  );
  for (const part of parts) {
    if (fresh || part.kind === 'whole') {
      whole.push(wholeTab(part));
    } else if (part.kind === 'kept') {
      const column = (columns[kept.indexOf(part)] ?? []).map((row) => row[0]);
      if (isKeptLayout(part.table, column)) {
        patches.push(planDayTable(part.table, column.slice(2).map(readDay), from, also));
      } else {
        whole.push(wholeTab(part));
      }
    } else {
      const i = cash.indexOf(part);
      const plan = planCash(
        part.month,
        part.closes,
        heads[i * 2] ?? [],
        heads[i * 2 + 1]?.[0]?.[0],
        from,
      );
      if (plan) patches.push(plan);
      else whole.push(part.tab);
    }
  }
  if (whole.length > 0) await google.write(id, whole, info);
  if (patches.length > 0) await google.patch(id, patches, info);
}

export async function syncOutlet(
  google: GoogleClient,
  job: SheetJob,
  data: OutletExport,
  rootFolderId: string,
  now: Date,
  /** The CA workbook's data; left out, only the outlet's sheet is written. */
  accounts?: AccountsExport,
  /** Attendance from Hazri for this outlet's shop; left out when the café isn't linked. */
  attendance?: { shopName: string; days: HazriDay[] },
): Promise<SyncResult> {
  const result: SyncResult = {
    folderId: job.folder_id,
    sharedWith: [...job.shared_with],
    spreadsheetId: job.spreadsheet_id,
    accountsSpreadsheetId: job.accounts_spreadsheet_id,
    error: null,
    busy: false,
  };
  // What a "not found" would mean: the folder went missing, or a sheet did.
  let stage: 'folder' | 'sheet' | 'accounts' = 'folder';
  try {
    result.folderId ??= await google.createFolder(folderName(job), rootFolderId);
    const folderId = result.folderId;

    // Only the café's current owners: new owners get it, removed or switched-off ones lose it.
    const owners = job.owner_emails.map((e) => e.toLowerCase());
    for (const email of owners) {
      if (result.sharedWith.some((x) => x.toLowerCase() === email)) continue;
      await google.share(folderId, email, SHARE_MESSAGE);
      result.sharedWith.push(email);
    }
    // A café that shows no owner at all is more likely a hiccup than a real change: keep access.
    for (const email of owners.length > 0 ? [...result.sharedWith] : []) {
      if (owners.includes(email.toLowerCase())) continue;
      await google.unshare(folderId, email);
      result.sharedWith = result.sharedWith.filter((x) => x !== email);
    }

    stage = result.spreadsheetId ? 'sheet' : 'folder';
    let fresh = false;
    if (!result.spreadsheetId) {
      result.spreadsheetId = await google.createSpreadsheet(sheetName(job), folderId);
      fresh = true;
    }
    stage = 'sheet';
    const parts = outletSheet(data, now);
    parts.push({
      kind: 'whole',
      tab: staffTab(data.staff, attendance?.days ?? [], attendance !== undefined),
    });
    if (attendance) {
      const shop: ShopTimes = new Map(
        data.timings.map((t) => [t.day, { openedAt: t.openedAt, closedAt: t.closedAt }]),
      );
      parts.push({
        kind: 'kept',
        table: attendanceTab(attendance.days, shop),
      });
    }
    const from = liveFrom(data.to);
    await writeParts(
      google,
      result.spreadsheetId,
      parts,
      fresh,
      from,
      lateCloses(data.timings, from, now),
    );

    if (accounts) {
      stage = result.accountsSpreadsheetId ? 'accounts' : 'folder';
      let made = false;
      if (!result.accountsSpreadsheetId) {
        result.accountsSpreadsheetId = await google.createSpreadsheet(accountsName(job), folderId);
        made = true;
      }
      stage = 'accounts';
      await writeParts(
        google,
        result.accountsSpreadsheetId,
        accountsSheet(accounts, now),
        made,
        liveFrom(accounts.today),
      );
    }
  } catch (e) {
    if (e instanceof GoogleError) {
      result.error = e.message;
      result.busy = e.status === 429;
      // Deleted in Drive: forget it, and the next run makes a new one.
      if (e.status === 404 && stage === 'sheet') result.spreadsheetId = null;
      if (e.status === 404 && stage === 'accounts') result.accountsSpreadsheetId = null;
      if (e.status === 404 && stage === 'folder') {
        result.folderId = null;
        result.sharedWith = [];
        result.spreadsheetId = null;
        result.accountsSpreadsheetId = null;
        result.error = 'The café’s folder was deleted. Counter makes a new one next hour.';
      }
    } else {
      console.error('sheets', job.outlet_id, e);
      result.error = 'Couldn’t update the sheet. It will try again next hour.';
    }
  }
  return result;
}

/**
 * The caf�'s owner dashboard: every outlet together, in the caf�'s folder (made by the outlets'
 * sync first). Returns the sheet's id, null when it was deleted in Drive (made again next hour).
 */
export async function syncDashboard(
  google: GoogleClient,
  job: Pick<SheetJob, 'org_name'>,
  folderId: string,
  spreadsheetId: string | null,
  outlets: DashboardOutlet[],
  now: Date,
): Promise<{ spreadsheetId: string | null; error: string | null; busy: boolean }> {
  let id = spreadsheetId;
  try {
    let fresh = false;
    if (!id) {
      id = await google.createSpreadsheet(dashboardName(job), folderId);
      fresh = true;
    }
    const tabs = dashboardTabs(job.org_name, outlets, now);
    const info = await ensureTabs(google, id, tabs, fresh);
    await google.write(id, tabs, info);
    return { spreadsheetId: id, error: null, busy: false };
  } catch (e) {
    if (e instanceof GoogleError) {
      return {
        spreadsheetId: e.status === 404 ? null : id,
        error: e.message,
        busy: e.status === 429,
      };
    }
    console.error('sheets dashboard', e);
    return { spreadsheetId: id, error: 'Couldn�t update the dashboard.', busy: false };
  }
}
