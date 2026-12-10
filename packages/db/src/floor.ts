// What the owner sets up for the billing screen: named discounts, and the tables at each outlet.
import type { TableSpec } from '@repo/pos-core';
import type { Db } from './client.ts';

export interface DiscountPreset {
  id: string;
  /** "Staff", also the reason written on the bill. */
  name: string;
  kind: 'percent' | 'amount';
  /** Basis points for a percentage, paise for an amount. */
  value: number;
}

const LIMIT = 200;

export async function listDiscountPresets(db: Db, orgId: string): Promise<DiscountPreset[]> {
  const { data, error } = await db
    .from('discount_presets')
    .select('id, name, kind, value')
    .eq('org_id', orgId)
    .order('sort')
    .order('name')
    .limit(LIMIT);
  if (error) throw error;
  return data.map((d) => ({
    id: d.id,
    name: d.name,
    kind: d.kind === 'amount' ? 'amount' : 'percent',
    value: d.value,
  }));
}

export async function addDiscountPreset(
  db: Db,
  orgId: string,
  preset: Omit<DiscountPreset, 'id'>,
): Promise<void> {
  const { error } = await db.from('discount_presets').insert({
    org_id: orgId,
    name: preset.name.trim(),
    kind: preset.kind,
    value: preset.value,
  });
  if (error) throw error;
}

export async function removeDiscountPreset(db: Db, id: string): Promise<void> {
  const { error } = await db.from('discount_presets').delete().eq('id', id);
  if (error) throw error;
}

export async function listTables(db: Db, outletId: string): Promise<TableSpec[]> {
  const { data, error } = await db
    .from('outlet_tables')
    .select('id, name, area, seats')
    .eq('outlet_id', outletId)
    .order('sort')
    .limit(LIMIT);
  if (error) throw error;
  return data;
}

/** Adds tables after the ones already there. */
export async function addTables(
  db: Db,
  t: { orgId: string; outletId: string; names: string[]; area: string; seats: number | null },
  after: number,
): Promise<void> {
  const { error } = await db.from('outlet_tables').insert(
    t.names.map((name, i) => ({
      org_id: t.orgId,
      outlet_id: t.outletId,
      name,
      area: t.area.trim(),
      seats: t.seats,
      sort: after + i + 1,
    })),
  );
  if (error) throw error;
}

export async function removeTable(db: Db, id: string): Promise<void> {
  const { error } = await db.from('outlet_tables').delete().eq('id', id);
  if (error) throw error;
}
