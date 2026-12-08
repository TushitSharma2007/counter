// The few Google Sheets API calls we need: list tabs, add tabs, and replace their contents.
import { z } from 'zod';

const API = 'https://sheets.googleapis.com/v4/spreadsheets';

export type SheetValue = string | number;

export interface Tab {
  title: string;
  values: SheetValue[][];
}

/** Why a sync failed, in words for the owner. */
export class SheetsError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'SheetsError';
  }
}

function explain(status: number, serviceEmail: string): string {
  if (status === 403) return `Share the sheet with ${serviceEmail} as an Editor.`;
  if (status === 404) return 'That sheet wasn’t found. Check the link.';
  if (status === 429) return 'Google is busy. It will try again next hour.';
  return `Google Sheets said no (${String(status)}). It will try again next hour.`;
}

/** A sheet link or a bare id -> the spreadsheet id, or null. */
export function spreadsheetIdFrom(input: string): string | null {
  const text = input.trim();
  const fromUrl = /\/spreadsheets\/d\/([A-Za-z0-9_-]{20,100})/.exec(text);
  if (fromUrl?.[1]) return fromUrl[1];
  return /^[A-Za-z0-9_-]{20,100}$/.test(text) ? text : null;
}

/** A1 notation for a whole tab: names are quoted, with quotes doubled. */
export const tabRange = (title: string) => `'${title.replace(/'/g, "''")}'`;

export function sheetsClient(token: string, serviceEmail: string, fetchFn: typeof fetch = fetch) {
  const call = async (path: string, init?: { method: string; body: unknown }): Promise<unknown> => {
    const res = await fetchFn(`${API}/${path}`, {
      method: init?.method ?? 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      ...(init ? { body: JSON.stringify(init.body) } : {}),
    });
    if (!res.ok) throw new SheetsError(explain(res.status, serviceEmail), res.status);
    return res.json();
  };

  return {
    /** The tabs already in the spreadsheet. */
    async tabs(id: string): Promise<{ sheetId: number; title: string }[]> {
      const body = z
        .object({
          sheets: z
            .array(z.object({ properties: z.object({ sheetId: z.number(), title: z.string() }) }))
            .default([]),
        })
        .parse(await call(`${id}?fields=sheets.properties(sheetId,title)`));
      return body.sheets.map((s) => s.properties);
    },

    /** Adds tabs, each with a bold, frozen header row. */
    async addTabs(id: string, titles: string[]): Promise<void> {
      if (titles.length === 0) return;
      const added = z
        .object({
          replies: z.array(
            z.object({ addSheet: z.object({ properties: z.object({ sheetId: z.number() }) }) }),
          ),
        })
        .parse(
          await call(`${id}:batchUpdate`, {
            method: 'POST',
            body: {
              requests: titles.map((title) => ({
                addSheet: { properties: { title, gridProperties: { frozenRowCount: 1 } } },
              })),
            },
          }),
        );
      await call(`${id}:batchUpdate`, {
        method: 'POST',
        body: {
          requests: added.replies.map((r) => ({
            repeatCell: {
              range: { sheetId: r.addSheet.properties.sheetId, startRowIndex: 0, endRowIndex: 1 },
              cell: { userEnteredFormat: { textFormat: { bold: true } } },
              fields: 'userEnteredFormat.textFormat.bold',
            },
          })),
        },
      });
    },

    /** Empties these tabs and writes them again, in two calls. */
    async replace(id: string, tabs: Tab[]): Promise<void> {
      await call(`${id}/values:batchClear`, {
        method: 'POST',
        body: { ranges: tabs.map((t) => tabRange(t.title)) },
      });
      await call(`${id}/values:batchUpdate`, {
        method: 'POST',
        body: {
          valueInputOption: 'USER_ENTERED',
          data: tabs.map((t) => ({ range: `${tabRange(t.title)}!A1`, values: t.values })),
        },
      });
    },
  };
}
