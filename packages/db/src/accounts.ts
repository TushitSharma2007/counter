// Monthly accounts for the CA: what the owner types in that Counter can't know (bank balance,
// supplier dues, loans, other assets and money owed, capital, other drawings) and the outlet's
// fixed assets. Owners only; the database checks. Counter's own numbers go straight to the sheet.
import { z } from 'zod';
import type { Db } from './client.ts';

const paise = z.number().int().min(-100_000_000_000).max(100_000_000_000);

export const ENTRY_FIELDS = [
  'bankPaise',
  'supplierDuesPaise',
  'loansPaise',
  'otherAssetsPaise',
  'otherLiabilitiesPaise',
  'capitalPaise',
  'drawingsPaise',
] as const;
export type EntryField = (typeof ENTRY_FIELDS)[number];

const COLUMN: Record<EntryField, string> = {
  bankPaise: 'bank_paise',
  supplierDuesPaise: 'supplier_dues_paise',
  loansPaise: 'loans_paise',
  otherAssetsPaise: 'other_assets_paise',
  otherLiabilitiesPaise: 'other_liabilities_paise',
  capitalPaise: 'capital_paise',
  drawingsPaise: 'drawings_paise',
};

export const AccountEntry = z.object({
  orgId: z.uuid(),
  outletId: z.uuid(),
  /** The first of the month, "2026-12-01". */
  month: z.iso.date().refine((d) => d.endsWith('-01'), 'The first of a month'),
  bankPaise: paise.nullable(),
  supplierDuesPaise: paise.min(0).nullable(),
  loansPaise: paise.min(0).nullable(),
  otherAssetsPaise: paise.min(0).nullable(),
  otherLiabilitiesPaise: paise.min(0).nullable(),
  capitalPaise: paise.nullable(),
  drawingsPaise: paise.min(0).nullable(),
  note: z.string().trim().max(500).nullable(),
});
export type AccountEntry = z.infer<typeof AccountEntry>;

export interface EntryState {
  /** What was typed for this month (nulls where blank). */
  entry: AccountEntry;
  /** For a blank balance: the last figure typed before, and its month. Drawings don't carry. */
  carried: Partial<Record<EntryField, { paise: number; month: string }>>;
}

interface Row {
  month: string;
  note: string | null;
  [column: string]: string | number | null;
}

/** This month's figures and what carries into it from earlier months. */
export async function fetchAccountEntry(
  db: Db,
  orgId: string,
  outletId: string,
  month: string,
): Promise<EntryState> {
  const { data, error } = await db
    .from('account_entries')
    .select('month, note, ' + Object.values(COLUMN).join(', '))
    .eq('outlet_id', outletId)
    .lte('month', month)
    .order('month', { ascending: false })
    .limit(120);
  if (error) throw error;
  const rows = data as unknown as Row[];
  const own = rows.find((r) => r.month === month);
  const value = (r: Row | undefined, f: EntryField) => {
    const v = r?.[COLUMN[f]];
    return typeof v === 'number' ? v : null;
  };
  const entry: AccountEntry = {
    orgId,
    outletId,
    month,
    bankPaise: value(own, 'bankPaise'),
    supplierDuesPaise: value(own, 'supplierDuesPaise'),
    loansPaise: value(own, 'loansPaise'),
    otherAssetsPaise: value(own, 'otherAssetsPaise'),
    otherLiabilitiesPaise: value(own, 'otherLiabilitiesPaise'),
    capitalPaise: value(own, 'capitalPaise'),
    drawingsPaise: value(own, 'drawingsPaise'),
    note: own?.note ?? null,
  };
  const carried: EntryState['carried'] = {};
  for (const f of ENTRY_FIELDS) {
    if (f === 'drawingsPaise' || entry[f] !== null) continue;
    const earlier = rows.find((r) => r.month < month && value(r, f) !== null);
    const v = value(earlier, f);
    if (earlier && v !== null) carried[f] = { paise: v, month: earlier.month };
  }
  return { entry, carried };
}

export async function saveAccountEntry(db: Db, input: AccountEntry): Promise<void> {
  const e = AccountEntry.parse(input);
  const { error } = await db.from('account_entries').upsert(
    {
      org_id: e.orgId,
      outlet_id: e.outletId,
      month: e.month,
      bank_paise: e.bankPaise,
      supplier_dues_paise: e.supplierDuesPaise,
      loans_paise: e.loansPaise,
      other_assets_paise: e.otherAssetsPaise,
      other_liabilities_paise: e.otherLiabilitiesPaise,
      capital_paise: e.capitalPaise,
      drawings_paise: e.drawingsPaise,
      note: e.note === '' ? null : e.note,
    },
    { onConflict: 'outlet_id,month' },
  );
  if (error) throw error;
}

export interface FixedAsset {
  id: string;
  name: string;
  boughtOn: string;
  costPaise: number;
  soldOn: string | null;
}

export async function listFixedAssets(db: Db, outletId: string): Promise<FixedAsset[]> {
  const { data, error } = await db
    .from('fixed_assets')
    .select('id, name, bought_on, cost_paise, sold_on')
    .eq('outlet_id', outletId)
    .order('bought_on')
    .limit(500);
  if (error) throw error;
  return data.map((a) => ({
    id: a.id,
    name: a.name,
    boughtOn: a.bought_on,
    costPaise: a.cost_paise,
    soldOn: a.sold_on,
  }));
}

export const FixedAssetInput = z.object({
  orgId: z.uuid(),
  outletId: z.uuid(),
  name: z.string().trim().min(1).max(120),
  boughtOn: z.iso.date(),
  costPaise: z.number().int().positive().max(100_000_000_000),
});
export type FixedAssetInput = z.infer<typeof FixedAssetInput>;

export async function addFixedAsset(db: Db, input: FixedAssetInput): Promise<void> {
  const a = FixedAssetInput.parse(input);
  const { error } = await db.from('fixed_assets').insert({
    org_id: a.orgId,
    outlet_id: a.outletId,
    name: a.name,
    bought_on: a.boughtOn,
    cost_paise: a.costPaise,
  });
  if (error) throw error;
}

/** Sold, given away or thrown out on a day: it stops counting after that. */
export async function markAssetGone(db: Db, id: string, soldOn: string | null): Promise<void> {
  const { error } = await db.from('fixed_assets').update({ sold_on: soldOn }).eq('id', id);
  if (error) throw error;
}
