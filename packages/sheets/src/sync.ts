// One sync: make sure Counter's tabs exist, then rewrite them. Two or three API calls per café,
// well inside Google's 60 writes a minute.
import type { sheetsClient } from './client.ts';
import { type SheetExport, sheetTabs, TAB_TITLES } from './layout.ts';

export async function syncSheet(
  client: ReturnType<typeof sheetsClient>,
  spreadsheetId: string,
  data: SheetExport,
  now: Date,
): Promise<void> {
  const have = new Set((await client.tabs(spreadsheetId)).map((t) => t.title));
  await client.addTabs(
    spreadsheetId,
    TAB_TITLES.filter((t) => !have.has(t)),
  );
  await client.replace(spreadsheetId, sheetTabs(data, now));
}
