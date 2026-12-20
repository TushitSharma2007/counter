// Inventory (CLAUDE.md §5 item 7): materials, recipes, vendors, stock levels and the changes that
// move stock (purchases, wastage, counts, transfers). Sales and voids move stock by themselves in
// the database when bills sync.
import { z } from 'zod';
import type { Json } from '@repo/types';
import type { Db } from './client.ts';

export const UNITS = ['g', 'ml', 'pc'] as const;
export type Unit = (typeof UNITS)[number];

export interface Material {
  id: string;
  name: string;
  unit: Unit;
  /** Paise per gram, millilitre or piece. */
  costPaisePerUnit: number;
  lowStockAt: number;
  isActive: boolean;
  /** Made here: how much one batch makes (in its unit). Null: bought. */
  batchYield: number | null;
  /** A cup: counted at opening and closing, and on the sheet's Cups tab. */
  isCup: boolean;
}

export interface Vendor {
  id: string;
  name: string;
  phone: string | null;
  gstin: string | null;
  note: string | null;
  isActive: boolean;
}

export interface StockLevel {
  outletId: string;
  outletName: string;
  materialId: string;
  name: string;
  unit: Unit;
  qty: number;
  isLow: boolean;
  lowStockAt: number;
  costPaisePerUnit: number;
  valuePaise: number;
  lastAt: string | null;
}

export interface RecipeLine {
  id: string;
  itemId: string | null;
  variantId: string | null;
  modifierId: string | null;
  /** A batch recipe line: the material made here that uses this one. */
  preparedId: string | null;
  materialId: string;
  qty: number;
}

export type MovementKind =
  | 'opening'
  | 'purchase'
  | 'sale'
  | 'void'
  | 'wastage'
  | 'count'
  | 'transfer_in'
  | 'transfer_out'
  | 'production_in'
  | 'production_out';

export interface Movement {
  id: string;
  outletId: string;
  materialId: string;
  materialName: string;
  unit: Unit;
  kind: MovementKind;
  qty: number;
  reason: string | null;
  createdAt: string;
}

export interface Purchase {
  id: string;
  outletId: string;
  vendorName: string | null;
  invoiceRef: string | null;
  purchasedOn: string;
  totalPaise: number;
  note: string | null;
}

const asUnit = (u: string): Unit => (UNITS.includes(u as Unit) ? (u as Unit) : 'pc');

export const MaterialInput = z.object({
  id: z.uuid().optional(),
  orgId: z.uuid(),
  name: z.string().trim().min(1, 'Name it').max(60),
  unit: z.enum(UNITS),
  lowStockAt: z.number().min(0, 'Can’t be negative'),
  /** Made here: how much one batch makes. Null or absent: bought. */
  batchYield: z.number().positive('Say how much one batch makes').nullable().optional(),
  isCup: z.boolean().optional(),
});
export type MaterialInput = z.input<typeof MaterialInput>;

export const VendorInput = z.object({
  id: z.uuid().optional(),
  orgId: z.uuid(),
  name: z.string().trim().min(1, 'Name the vendor').max(80),
  phone: z.string().trim().max(20).optional(),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'That isn’t a valid GSTIN')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  note: z.string().trim().max(200).optional(),
});
export type VendorInput = z.input<typeof VendorInput>;

const Qty = z.number().positive('Enter a quantity');

export const PurchaseInput = z.object({
  outletId: z.uuid(),
  vendorId: z.uuid().optional(),
  invoiceRef: z.string().trim().max(40).optional(),
  purchasedOn: z.iso.date(),
  note: z.string().trim().max(200).optional(),
  lines: z
    .array(z.object({ materialId: z.uuid(), qty: Qty, totalPaise: z.number().int().min(0) }))
    .min(1, 'Add what was bought'),
});
export type PurchaseInput = z.input<typeof PurchaseInput>;

export const StockChangeInput = z.object({
  outletId: z.uuid(),
  kind: z.enum(['wastage', 'count', 'opening']),
  reason: z.string().trim().max(120).optional(),
  lines: z
    .array(z.object({ materialId: z.uuid(), qty: z.number().min(0) }))
    .min(1, 'Add a material'),
});
export type StockChangeInput = z.input<typeof StockChangeInput>;

export const TransferInput = z.object({
  fromOutletId: z.uuid(),
  toOutletId: z.uuid(),
  note: z.string().trim().max(120).optional(),
  lines: z.array(z.object({ materialId: z.uuid(), qty: Qty })).min(1, 'Add a material'),
});
export type TransferInput = z.input<typeof TransferInput>;

export const ProductionInput = z.object({
  outletId: z.uuid(),
  materialId: z.uuid(),
  qty: Qty,
  note: z.string().trim().max(120).optional(),
});
export type ProductionInput = z.input<typeof ProductionInput>;

export async function listMaterials(db: Db, orgId: string): Promise<Material[]> {
  const { data, error } = await db
    .from('raw_materials')
    .select('id, name, unit, cost_paise_per_unit, low_stock_at, is_active, batch_yield, is_cup')
    .eq('org_id', orgId)
    .order('name')
    .limit(500);
  if (error) throw error;
  return data.map((m) => ({
    id: m.id,
    name: m.name,
    unit: asUnit(m.unit),
    costPaisePerUnit: m.cost_paise_per_unit,
    lowStockAt: m.low_stock_at,
    isActive: m.is_active,
    batchYield: m.batch_yield,
    isCup: m.is_cup,
  }));
}

export async function saveMaterial(db: Db, input: MaterialInput): Promise<void> {
  const m = MaterialInput.parse(input);
  const row = {
    org_id: m.orgId,
    name: m.name,
    unit: m.unit,
    low_stock_at: m.lowStockAt,
    ...(m.batchYield === undefined ? {} : { batch_yield: m.batchYield }),
    ...(m.isCup === undefined ? {} : { is_cup: m.isCup }),
  };
  const { error } = m.id
    ? await db.from('raw_materials').update(row).eq('id', m.id)
    : await db.from('raw_materials').insert(row);
  if (error) {
    if (error.code === '23505') throw new Error('There is already a material with that name.');
    if (error.code === '22023') throw new Error(error.message);
    if (error.code === '23514') throw new Error('A cup is counted in pieces.');
    throw error;
  }
}

export async function setMaterialActive(db: Db, id: string, isActive: boolean): Promise<void> {
  const { error } = await db.from('raw_materials').update({ is_active: isActive }).eq('id', id);
  if (error) throw error;
}

export async function listVendors(db: Db, orgId: string): Promise<Vendor[]> {
  const { data, error } = await db
    .from('vendors')
    .select('id, name, phone, gstin, note, is_active')
    .eq('org_id', orgId)
    .order('name')
    .limit(500);
  if (error) throw error;
  return data.map((v) => ({
    id: v.id,
    name: v.name,
    phone: v.phone,
    gstin: v.gstin,
    note: v.note,
    isActive: v.is_active,
  }));
}

export async function saveVendor(db: Db, input: VendorInput): Promise<void> {
  const v = VendorInput.parse(input);
  const row = {
    org_id: v.orgId,
    name: v.name,
    phone: v.phone ?? null,
    gstin: v.gstin ?? null,
    note: v.note ?? null,
  };
  const { error } = v.id
    ? await db.from('vendors').update(row).eq('id', v.id)
    : await db.from('vendors').insert(row);
  if (error) {
    if (error.code === '23505') throw new Error('There is already a vendor with that name.');
    throw error;
  }
}

export async function fetchStock(db: Db, orgId: string, outletId?: string): Promise<StockLevel[]> {
  let query = db.from('stock_levels').select('*').eq('org_id', orgId).order('name').limit(2_000);
  if (outletId) query = query.eq('outlet_id', outletId);
  const { data, error } = await query;
  if (error) throw error;
  return data.map((s) => ({
    outletId: s.outlet_id,
    outletName: s.outlet_name,
    materialId: s.raw_material_id,
    name: s.name,
    unit: asUnit(s.unit),
    qty: s.qty ?? 0,
    isLow: s.is_low ?? false,
    lowStockAt: s.low_stock_at,
    costPaisePerUnit: s.cost_paise_per_unit,
    valuePaise: s.value_paise ?? 0,
    lastAt: s.last_at,
  }));
}

export async function listRecipeLines(db: Db, orgId: string): Promise<RecipeLine[]> {
  const { data, error } = await db
    .from('recipe_lines')
    .select('id, item_id, variant_id, modifier_id, prepared_id, raw_material_id, qty')
    .eq('org_id', orgId)
    .limit(5_000);
  if (error) throw error;
  return data.map((r) => ({
    id: r.id,
    itemId: r.item_id,
    variantId: r.variant_id,
    modifierId: r.modifier_id,
    preparedId: r.prepared_id,
    materialId: r.raw_material_id,
    qty: r.qty,
  }));
}

/** Replaces one recipe: an item's own, one size's, or one add-on's. */
export async function saveRecipe(
  db: Db,
  orgId: string,
  target: { itemId: string; variantId: string | null } | { modifierId: string },
  lines: { materialId: string; qty: number }[],
): Promise<void> {
  let remove = db.from('recipe_lines').delete().eq('org_id', orgId);
  if ('modifierId' in target) remove = remove.eq('modifier_id', target.modifierId);
  else {
    remove = remove.eq('item_id', target.itemId);
    remove = target.variantId
      ? remove.eq('variant_id', target.variantId)
      : remove.is('variant_id', null);
  }
  const { error: removeError } = await remove;
  if (removeError) throw removeError;
  const rows = lines
    .filter((l) => l.qty > 0)
    .map((l) => ({
      org_id: orgId,
      item_id: 'itemId' in target ? target.itemId : null,
      variant_id: 'itemId' in target ? target.variantId : null,
      modifier_id: 'modifierId' in target ? target.modifierId : null,
      raw_material_id: l.materialId,
      qty: l.qty,
    }));
  if (rows.length === 0) return;
  const { error } = await db.from('recipe_lines').insert(rows);
  if (error) throw error;
}

/** Replaces the batch recipe of a material made here; returns its new cost per unit. */
export async function saveBatchRecipe(
  db: Db,
  materialId: string,
  lines: { materialId: string; qty: number }[],
): Promise<number> {
  const { data, error } = await db.rpc('save_batch_recipe', {
    p: { materialId, lines: lines.filter((l) => l.qty > 0) },
  });
  if (error) throw error.code === '22023' ? new Error(error.message) : error;
  return data;
}

/** A batch made at an outlet: its inputs come out of stock, the batch goes in. */
export async function recordProduction(db: Db, input: ProductionInput): Promise<string> {
  const p = ProductionInput.parse(input);
  const { data, error } = await db.rpc('record_production', { p: p as unknown as Json });
  if (error) throw error.code === '22023' ? new Error(error.message) : error;
  return data;
}

export async function recordPurchase(db: Db, input: PurchaseInput): Promise<string> {
  const p = PurchaseInput.parse(input);
  const { data, error } = await db.rpc('record_purchase', { p: p as unknown as Json });
  if (error) throw error;
  return data;
}

export async function recordStockChange(db: Db, input: StockChangeInput): Promise<number> {
  const p = StockChangeInput.parse(input);
  const { data, error } = await db.rpc('record_stock', { p: p as unknown as Json });
  if (error) throw error;
  return data;
}

export async function transferStock(db: Db, input: TransferInput): Promise<string> {
  const p = TransferInput.parse(input);
  const { data, error } = await db.rpc('transfer_stock', { p: p as unknown as Json });
  if (error) throw error;
  return data;
}

export async function listMovements(
  db: Db,
  { orgId, outletId, limit = 200 }: { orgId: string; outletId?: string; limit?: number },
): Promise<Movement[]> {
  let query = db
    .from('stock_movements')
    .select(
      'id, outlet_id, raw_material_id, kind, qty, reason, created_at, raw_materials (name, unit)',
    )
    .eq('org_id', orgId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (outletId) query = query.eq('outlet_id', outletId);
  const { data, error } = await query;
  if (error) throw error;
  return data.map((m) => ({
    id: m.id,
    outletId: m.outlet_id,
    materialId: m.raw_material_id,
    materialName: m.raw_materials.name,
    unit: asUnit(m.raw_materials.unit),
    kind: m.kind as MovementKind,
    qty: m.qty,
    reason: m.reason,
    createdAt: m.created_at,
  }));
}

export async function listPurchases(
  db: Db,
  {
    orgId,
    outletId,
    from,
    to,
    limit = 100,
  }: { orgId: string; outletId?: string; from?: string; to?: string; limit?: number },
): Promise<Purchase[]> {
  let query = db
    .from('purchases')
    .select('id, outlet_id, invoice_ref, purchased_on, total_paise, note, vendors (name)')
    .eq('org_id', orgId)
    .order('purchased_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(limit);
  if (outletId) query = query.eq('outlet_id', outletId);
  if (from) query = query.gte('purchased_on', from);
  if (to) query = query.lte('purchased_on', to);
  const { data, error } = await query;
  if (error) throw error;
  return data.map((p) => ({
    id: p.id,
    outletId: p.outlet_id,
    vendorName: p.vendors?.name ?? null,
    invoiceRef: p.invoice_ref,
    purchasedOn: p.purchased_on,
    totalPaise: p.total_paise,
    note: p.note,
  }));
}

export interface ItemProfit {
  itemId: string | null;
  name: string;
  variantName: string | null;
  qty: number;
  /** After discounts, without GST. */
  revenuePaise: number;
  /** What the stock each sale used cost at the time. */
  costPaise: number;
  /** Sold with no recipe, so with no cost counted. */
  uncostedQty: number;
}

const ItemProfitRow = z.object({
  itemId: z.string().nullable(),
  name: z.string(),
  variantName: z.string().nullable(),
  qty: z.number(),
  revenuePaise: z.number(),
  costPaise: z.number(),
  uncostedQty: z.number(),
});

/** Profit by item and size over business days [from, to], at one outlet or all. */
export async function fetchItemProfit(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<ItemProfit[]> {
  const { data, error } = await db.rpc('item_profit', {
    p_org: orgId,
    p_from: from,
    p_to: to,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return z.array(ItemProfitRow).parse(data);
}

export interface StockReportRow {
  materialId: string;
  name: string;
  unit: Unit;
  madeHere: boolean;
  costPaisePerUnit: number;
  /** Quantities in the material's own unit; ins and outs are positive. */
  opening: number;
  purchased: number;
  received: number;
  made: number;
  sold: number;
  usedInBatches: number;
  wasted: number;
  sent: number;
  /** Counts found this much more (or, negative, less) than the books said. */
  countDifference: number;
  closing: number;
  /** At what the stock cost when it moved. */
  soldCostPaise: number;
  wastedCostPaise: number;
  countCostPaise: number;
  /** At today's cost. */
  openingValuePaise: number;
  closingValuePaise: number;
}

const StockReportRowSchema = z.object({
  materialId: z.string(),
  name: z.string(),
  unit: z.string().transform(asUnit),
  madeHere: z.boolean(),
  costPaisePerUnit: z.number(),
  opening: z.number(),
  purchased: z.number(),
  received: z.number(),
  made: z.number(),
  sold: z.number(),
  usedInBatches: z.number(),
  wasted: z.number(),
  sent: z.number(),
  countDifference: z.number(),
  closing: z.number(),
  soldCostPaise: z.number(),
  wastedCostPaise: z.number(),
  countCostPaise: z.number(),
  openingValuePaise: z.number(),
  closingValuePaise: z.number(),
});

/** Opening and closing stock per material at one outlet over business days [from, to]. */
export async function fetchStockReport(
  db: Db,
  { outletId, from, to }: { outletId: string; from: string; to: string },
): Promise<StockReportRow[]> {
  const { data, error } = await db.rpc('stock_report', {
    p_outlet: outletId,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return z.array(StockReportRowSchema).parse(data);
}

/** The business days in [from, to] (up to 62) on which stock was counted at an outlet. */
export async function fetchCountDays(
  db: Db,
  { outletId, from, to }: { outletId: string; from: string; to: string },
): Promise<string[]> {
  const { data, error } = await db.rpc('stock_count_days', {
    p_outlet: outletId,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return z.array(z.string()).parse(data);
}
