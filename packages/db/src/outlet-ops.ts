// Running the outlets from one page: status now, live orders, sold out items, closing checks,
// the activity log, and locking an outlet. All read through RPCs that decide who sees what.
import { z } from 'zod';
import type { Db } from './client.ts';

const OutletNow = z.object({
  id: z.string(),
  name: z.string(),
  code: z.string(),
  day: z.string(),
  opensAt: z.string().nullable(),
  closesAt: z.string().nullable(),
  openedAt: z.string().nullable(),
  openDrawers: z.number(),
  closedAt: z.string().nullable(),
  salesPaise: z.coerce.number(),
  bills: z.number(),
  lastBillAt: z.string().nullable(),
  running: z.number(),
  inKitchen: z.number(),
  soldOut: z.number(),
  lockedAt: z.string().nullable(),
  lockedBy: z.string().nullable(),
  lockNote: z.string().nullable(),
  /** Drawers still open from before the outlet's day: never closed. */
  oldDrawers: z.array(z.object({ code: z.string(), day: z.string() })).default([]),
  /** What its counters last said the server refused. */
  syncFailed: z.coerce.number().default(0),
});
const OutletStatus = z.object({ outlets: z.array(OutletNow), awaitingApproval: z.number() });
export type OutletNow = z.infer<typeof OutletNow>;
export type OutletStatus = z.infer<typeof OutletStatus>;

export async function fetchOutletStatus(db: Db, orgId: string): Promise<OutletStatus> {
  const { data, error } = await db.rpc('outlet_status', { p_org: z.uuid().parse(orgId) });
  if (error) throw error;
  return OutletStatus.parse(data);
}

const LiveLine = z.object({
  name: z.string(),
  qty: z.number(),
  variantName: z.string().nullish(),
});
const LiveOrders = z.object({
  running: z.array(
    z.object({
      id: z.string(),
      outletId: z.string(),
      outletName: z.string(),
      orderType: z.string(),
      table: z.string().nullable(),
      customerName: z.string().nullable(),
      openedBy: z.string().nullable(),
      openedAt: z.string(),
      scheduledFor: z.string().nullable(),
      channel: z.string().nullable(),
      lines: z.array(LiveLine.loose()),
      kitchen: z.enum(['new', 'preparing', 'ready', 'served']).nullable(),
    }),
  ),
  recent: z.array(
    z.object({
      id: z.string(),
      outletName: z.string(),
      billNumber: z.string(),
      totalPaise: z.coerce.number(),
      status: z.enum(['paid', 'void']),
      orderType: z.string(),
      channel: z.string().nullable(),
      billedBy: z.string().nullable(),
      createdAt: z.string(),
      items: z.string().nullable(),
    }),
  ),
});
export type LiveOrders = z.infer<typeof LiveOrders>;

export async function fetchLiveOrders(db: Db, orgId: string): Promise<LiveOrders> {
  const { data, error } = await db.rpc('live_orders', { p_org: z.uuid().parse(orgId) });
  if (error) throw error;
  return LiveOrders.parse(data);
}

const ClosingDay = z.object({
  outletId: z.string(),
  outletName: z.string(),
  day: z.string(),
  drawers: z.number(),
  drawersClosed: z.number(),
  lastClosedAt: z.string().nullable(),
  cashDiffPaise: z.coerce.number().nullable(),
  cups: z.number(),
  cupsCounted: z.number(),
  stockCounts: z.number(),
});
export type ClosingDay = z.infer<typeof ClosingDay>;

export async function fetchClosingTracker(db: Db, orgId: string, days = 7): Promise<ClosingDay[]> {
  const { data, error } = await db.rpc('closing_tracker', {
    p_org: z.uuid().parse(orgId),
    p_days: days,
  });
  if (error) throw error;
  return z.array(ClosingDay).parse(data);
}

const Activity = z.object({
  at: z.string(),
  outletName: z.string().nullable(),
  action: z.string(),
  details: z.record(z.string(), z.unknown()).nullable(),
  who: z.string().nullable(),
});
export type Activity = z.infer<typeof Activity>;

/** Newest first; pass the last one's time as `before` for the next page. */
export async function fetchActivity(
  db: Db,
  { orgId, before, limit = 60 }: { orgId: string; before?: string; limit?: number },
): Promise<Activity[]> {
  const { data, error } = await db.rpc('activity_log', {
    p_org: z.uuid().parse(orgId),
    p_limit: limit,
    ...(before ? { p_before: before } : {}),
  });
  if (error) throw error;
  return z.array(Activity).parse(data);
}

/** The owner locks an outlet (no billing there) or unlocks it. */
export async function setOutletLock(
  db: Db,
  { outletId, locked, note }: { outletId: string; locked: boolean; note?: string },
): Promise<void> {
  const { error } = await db.rpc('set_outlet_lock', {
    p_outlet: z.uuid().parse(outletId),
    p_locked: locked,
    ...(note ? { p_note: note.slice(0, 200) } : {}),
  });
  if (error) throw error;
}

export interface SoldOut {
  outletId: string;
  outletName: string;
  itemId: string;
  variantId: string | null;
  name: string;
  pricePaise: number | null;
  since: string;
}

/** Items marked sold out at the reader's outlets, longest first. */
export async function listSoldOut(db: Db, orgId: string): Promise<SoldOut[]> {
  const { data, error } = await db
    .from('item_outlet_overrides')
    .select(
      'outlet_id, item_id, variant_id, price_paise, updated_at, outlets (name, is_store), items (name), item_variants (name)',
    )
    .eq('org_id', z.uuid().parse(orgId))
    .eq('is_available', false)
    .order('updated_at')
    .limit(500);
  if (error) throw error;
  return data
    .filter((r) => !r.outlets.is_store)
    .map((r) => ({
      outletId: r.outlet_id,
      outletName: r.outlets.name,
      itemId: r.item_id,
      variantId: r.variant_id,
      name: r.item_variants ? `${r.items.name} (${r.item_variants.name})` : r.items.name,
      pricePaise: r.price_paise,
      since: r.updated_at,
    }));
}

export interface AwaitingOrder {
  id: string;
  number: number;
  outletName: string;
  /** The central store or the vendor it is ordered from. */
  from: string;
  placedBy: string;
  createdAt: string;
  note: string | null;
  lines: { name: string; qty: number; unit: 'g' | 'ml' | 'pc' }[];
}

/** Stock orders waiting for the owner's approval, oldest first. */
export async function listAwaitingApproval(db: Db, orgId: string): Promise<AwaitingOrder[]> {
  const { data, error } = await db
    .from('stock_orders')
    .select(
      'id, number, placed_by_name, created_at, note, outlet:outlets!stock_orders_outlet_id_org_id_fkey (name), store:outlets!stock_orders_from_outlet_id_org_id_fkey (name), vendors (name), stock_order_lines (qty, raw_materials (name, unit))',
    )
    .eq('org_id', z.uuid().parse(orgId))
    .eq('status', 'open')
    .is('approved_at', null)
    .order('created_at')
    .limit(100);
  if (error) throw error;
  return data.map((o) => ({
    id: o.id,
    number: o.number,
    outletName: o.outlet.name,
    from: o.vendors?.name ?? o.store?.name ?? 'Central store',
    placedBy: o.placed_by_name,
    createdAt: o.created_at,
    note: o.note,
    lines: o.stock_order_lines.map((l) => ({
      name: l.raw_materials.name,
      qty: l.qty,
      unit: z.enum(['g', 'ml', 'pc']).parse(l.raw_materials.unit),
    })),
  }));
}
