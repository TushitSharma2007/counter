// The Google Drive and Sheets calls Counter needs: make folders and sheets, share them, list
// tabs, add tabs, format cells and replace values.
import { z } from 'zod';
import type { Patch } from './keep.ts';
import { colName } from './keep.ts';
import { GoogleError, RECONNECT } from './oauth.ts';

const SHEETS = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE = 'https://www.googleapis.com/drive/v3/files';

export type SheetValue = string | number;

/** A cell range in a tab, counted from 0. */
export interface CellFormat {
  row: number;
  col: number;
  rows?: number;
  cols?: number;
  bold?: boolean;
  /** A yellow fill, like the café's Excel marks its FINAL difference. */
  highlight?: boolean;
  /** Red text: a difference that isn't zero. */
  red?: boolean;
}

export interface Tab {
  title: string;
  values: SheetValue[][];
  /** Tables freeze and bold their header row; the cash layout doesn't. */
  table: boolean;
  formats?: CellFormat[];
  /** Rows kept in view at the top, when not just the table's header. */
  frozen?: number;
}

export interface TabInfo {
  sheetId: number;
  title: string;
  rows: number;
  cols: number;
}

export const SPREADSHEET_TYPE = 'application/vnd.google-apps.spreadsheet';
const FOLDER_TYPE = 'application/vnd.google-apps.folder';

async function explain(res: Response): Promise<GoogleError> {
  const text = await res.text().catch(() => '');
  if (res.status === 401) return new GoogleError(RECONNECT, 401);
  if (res.status === 429 || (res.status === 403 && /rate|quota/i.test(text))) {
    return new GoogleError('Google is busy. It will try again next hour.', 429);
  }
  if (res.status === 404) {
    return new GoogleError('The sheet was deleted. Counter makes a new one next hour.', 404);
  }
  if (res.status === 403) return new GoogleError(RECONNECT, 403);
  return new GoogleError(
    `Google said no (${String(res.status)}). It will try again next hour.`,
    res.status,
  );
}

/** A1 notation for a whole tab: names are quoted, with quotes doubled. */
export const tabRange = (title: string) => `'${title.replace(/'/g, "''")}'`;

const rgb = (r: number, g: number, b: number) => ({ red: r / 255, green: g / 255, blue: b / 255 });

function formatRequest(sheetId: number, f: CellFormat): unknown {
  const format: Record<string, unknown> = {};
  const fields: string[] = [];
  if (f.bold !== undefined || f.red !== undefined) {
    format.textFormat = {
      ...(f.bold ? { bold: true } : {}),
      ...(f.red ? { foregroundColor: rgb(192, 0, 0) } : {}),
    };
    if (f.bold) fields.push('userEnteredFormat.textFormat.bold');
    if (f.red) fields.push('userEnteredFormat.textFormat.foregroundColor');
  }
  if (f.highlight) {
    format.backgroundColor = rgb(255, 235, 59);
    fields.push('userEnteredFormat.backgroundColor');
  }
  return {
    repeatCell: {
      range: {
        sheetId,
        startRowIndex: f.row,
        endRowIndex: f.row + (f.rows ?? 1),
        startColumnIndex: f.col,
        endColumnIndex: f.col + (f.cols ?? 1),
      },
      cell: { userEnteredFormat: format },
      fields: fields.join(','),
    },
  };
}

export function googleClient(token: string, fetchFn: typeof fetch = fetch) {
  const call = async (url: string, init?: { method: string; body: unknown }): Promise<unknown> => {
    const res = await fetchFn(url, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(init ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!res.ok) throw await explain(res);
    return res.json();
  };
  const created = z.object({ id: z.string() });

  const batchUpdate = (id: string, requests: unknown[]) =>
    call(`${SHEETS}/${id}:batchUpdate`, { method: 'POST', body: { requests } });

  return {
    async createFolder(name: string, parentId: string | null): Promise<string> {
      const body = await call(`${DRIVE}?fields=id`, {
        method: 'POST',
        body: { name, mimeType: FOLDER_TYPE, ...(parentId ? { parents: [parentId] } : {}) },
      });
      return created.parse(body).id;
    },

    async createSpreadsheet(name: string, folderId: string): Promise<string> {
      const body = await call(`${DRIVE}?fields=id`, {
        method: 'POST',
        body: { name, mimeType: SPREADSHEET_TYPE, parents: [folderId] },
      });
      return created.parse(body).id;
    },

    /** Lets someone edit a file or folder; Google emails them a link. */
    async share(fileId: string, email: string, message: string): Promise<void> {
      const q = new URLSearchParams({ sendNotificationEmail: 'true', emailMessage: message });
      await call(`${DRIVE}/${fileId}/permissions?${q.toString()}`, {
        method: 'POST',
        body: { type: 'user', role: 'writer', emailAddress: email },
      });
    },

    /**
     * Takes someone's access away (an owner who was removed or switched off). The file's own
     * owner (the seller's Google account) is never touched. Already gone: nothing to do.
     */
    async unshare(fileId: string, email: string): Promise<void> {
      const body = z
        .object({
          permissions: z
            .array(
              z.object({ id: z.string(), role: z.string(), emailAddress: z.string().optional() }),
            )
            .default([]),
        })
        .parse(
          await call(`${DRIVE}/${fileId}/permissions?fields=permissions(id,role,emailAddress)`),
        );
      for (const p of body.permissions) {
        if (p.role === 'owner' || p.emailAddress?.toLowerCase() !== email.toLowerCase()) continue;
        const res = await fetchFn(`${DRIVE}/${fileId}/permissions/${p.id}`, {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok && res.status !== 404) throw await explain(res);
      }
    },

    async tabs(id: string): Promise<TabInfo[]> {
      const body = z
        .object({
          sheets: z
            .array(
              z.object({
                properties: z.object({
                  sheetId: z.number(),
                  title: z.string(),
                  gridProperties: z
                    .object({ rowCount: z.number(), columnCount: z.number() })
                    .default({ rowCount: 1000, columnCount: 26 }),
                }),
              }),
            )
            .default([]),
        })
        .parse(
          await call(`${SHEETS}/${id}?fields=sheets.properties(sheetId,title,gridProperties)`),
        );
      return body.sheets.map(({ properties: p }) => ({
        sheetId: p.sheetId,
        title: p.title,
        rows: p.gridProperties.rowCount,
        cols: p.gridProperties.columnCount,
      }));
    },

    /** Adds tabs at the given positions; returns them with their new ids. */
    async addTabs(
      id: string,
      add: { title: string; index: number; table: boolean }[],
      remove: number[] = [],
    ): Promise<TabInfo[]> {
      if (add.length === 0 && remove.length === 0) return [];
      const body = z
        .object({
          replies: z.array(
            z.object({
              addSheet: z.object({ properties: z.object({ sheetId: z.number() }) }).optional(),
            }),
          ),
        })
        .parse(
          await batchUpdate(id, [
            ...add.map((t) => ({
              addSheet: {
                properties: {
                  title: t.title,
                  index: t.index,
                  gridProperties: {
                    rowCount: 1000,
                    columnCount: 26,
                    ...(t.table ? { frozenRowCount: 1 } : {}),
                  },
                },
              },
            })),
            ...remove.map((sheetId) => ({ deleteSheet: { sheetId } })),
          ]),
        );
      return add.map((t, i) => ({
        sheetId: body.replies[i]?.addSheet?.properties.sheetId ?? -1,
        title: t.title,
        rows: 1000,
        cols: 26,
      }));
    },

    /**
     * Writes these tabs: grows each grid to fit, resets and applies formats (one call), then
     * empties the tabs and writes the values (two calls).
     */
    async write(id: string, tabs: Tab[], info: TabInfo[]): Promise<void> {
      const requests: unknown[] = [];
      for (const tab of tabs) {
        const sheet = info.find((t) => t.title === tab.title);
        if (!sheet) continue;
        const rows = tab.values.length;
        const cols = Math.max(1, ...tab.values.map((r) => r.length));
        if (rows > sheet.rows) {
          requests.push({
            appendDimension: {
              sheetId: sheet.sheetId,
              dimension: 'ROWS',
              length: rows - sheet.rows + 50,
            },
          });
        }
        if (cols > sheet.cols) {
          requests.push({
            appendDimension: {
              sheetId: sheet.sheetId,
              dimension: 'COLUMNS',
              length: cols - sheet.cols + 8,
            },
          });
        }
        if (tab.frozen !== undefined) requests.push(frozenRequest(sheet.sheetId, tab.frozen));
        requests.push({
          repeatCell: {
            range: { sheetId: sheet.sheetId },
            cell: { userEnteredFormat: {} },
            fields: 'userEnteredFormat(textFormat,backgroundColor)',
          },
        });
        const formats = tab.table
          ? [{ row: 0, col: 0, cols, bold: true }, ...(tab.formats ?? [])]
          : (tab.formats ?? []);
        for (const f of formats) requests.push(formatRequest(sheet.sheetId, f));
      }
      if (requests.length > 0) await batchUpdate(id, requests);
      await call(`${SHEETS}/${id}/values:batchClear`, {
        method: 'POST',
        body: { ranges: tabs.map((t) => tabRange(t.title)) },
      });
      await call(`${SHEETS}/${id}/values:batchUpdate`, {
        method: 'POST',
        body: {
          valueInputOption: 'USER_ENTERED',
          data: tabs.map((t) => ({ range: `${tabRange(t.title)}!A1`, values: t.values })),
        },
      });
    },

    /**
     * What is in these ranges now (e.g. "'Daily sales'!A1:A"), one list of rows per range.
     * Unformatted: numbers as numbers and dates as day counts; formatted: as the sheet shows them.
     */
    async read(id: string, ranges: string[], formatted = false): Promise<unknown[][][]> {
      if (ranges.length === 0) return [];
      const q = new URLSearchParams({
        valueRenderOption: formatted ? 'FORMATTED_VALUE' : 'UNFORMATTED_VALUE',
        dateTimeRenderOption: 'SERIAL_NUMBER',
      });
      for (const r of ranges) q.append('ranges', r);
      const body = z
        .object({
          valueRanges: z
            .array(z.object({ values: z.array(z.array(z.unknown())).optional() }))
            .default([]),
        })
        .parse(await call(`${SHEETS}/${id}/values:batchGet?${q.toString()}`));
      return ranges.map((_, i) => body.valueRanges[i]?.values ?? []);
    },

    /**
     * Changes only parts of tabs: adds or removes rows (Google moves everything under them,
     * formulas included), clears and sets formats, then writes the values given.
     */
    async patch(id: string, patches: Patch[], info: TabInfo[]): Promise<void> {
      const requests: unknown[] = [];
      const data: { range: string; values: SheetValue[][] }[] = [];
      for (const p of patches) {
        const sheet = info.find((t) => t.title === p.title);
        if (!sheet) continue;
        const sheetId = sheet.sheetId;
        // Room for every row written or added, before rows are added in the middle.
        let need = 0;
        for (const w of p.writes) need = Math.max(need, w.row + w.values.length);
        let added = 0;
        for (const c of p.rows) if ('insert' in c) added += c.insert.count;
        const rowsNeeded = need + added + 1;
        if (rowsNeeded > sheet.rows) {
          requests.push({
            appendDimension: { sheetId, dimension: 'ROWS', length: rowsNeeded - sheet.rows + 50 },
          });
        }
        let colsNeeded = 0;
        for (const w of p.writes) {
          for (const r of w.values) colsNeeded = Math.max(colsNeeded, w.col + r.length);
        }
        if (colsNeeded > sheet.cols) {
          requests.push({
            appendDimension: { sheetId, dimension: 'COLUMNS', length: colsNeeded - sheet.cols + 8 },
          });
        }
        for (const c of p.rows) {
          if ('insert' in c) {
            requests.push({
              insertDimension: {
                range: {
                  sheetId,
                  dimension: 'ROWS',
                  startIndex: c.insert.at,
                  endIndex: c.insert.at + c.insert.count,
                },
                inheritFromBefore: false,
              },
            });
          } else {
            requests.push({
              deleteDimension: {
                range: {
                  sheetId,
                  dimension: 'ROWS',
                  startIndex: c.delete.at,
                  endIndex: c.delete.at + c.delete.count,
                },
              },
            });
          }
        }
        if (p.frozen !== undefined) requests.push(frozenRequest(sheetId, p.frozen));
        for (const r of p.resets) {
          requests.push({
            repeatCell: {
              range: {
                sheetId,
                startRowIndex: r.row,
                endRowIndex: r.row + r.rows,
                startColumnIndex: r.col,
                endColumnIndex: r.col + r.cols,
              },
              cell: { userEnteredFormat: {} },
              fields: 'userEnteredFormat(textFormat,backgroundColor)',
            },
          });
        }
        for (const f of p.formats) requests.push(formatRequest(sheetId, f));
        for (const w of p.writes) {
          data.push({
            range: `${tabRange(p.title)}!${colName(w.col)}${String(w.row + 1)}`,
            values: w.values,
          });
        }
      }
      if (requests.length > 0) await batchUpdate(id, requests);
      if (data.length > 0) {
        await call(`${SHEETS}/${id}/values:batchUpdate`, {
          method: 'POST',
          body: { valueInputOption: 'USER_ENTERED', data },
        });
      }
    },
  };
}

function frozenRequest(sheetId: number, rows: number): unknown {
  return {
    updateSheetProperties: {
      properties: { sheetId, gridProperties: { frozenRowCount: rows } },
      fields: 'gridProperties.frozenRowCount',
    },
  };
}

export type GoogleClient = ReturnType<typeof googleClient>;
