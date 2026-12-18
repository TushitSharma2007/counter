// Stock orders: an outlet asks its central store or a vendor for what it needs. The store sending,
// or the vendor delivering, moves the stock and closes the order.
import { z } from 'zod';
import type { Json } from '@repo/types';
import type { Db } from './client.ts';
import { PurchaseInput, UNITS, type Unit } from './inventory.ts';

const Need = z.object({
  materialId: z.string(),
  name: z.string(),
  unit: z.enum(UNITS),
  madeHere: z.boolean(),
  qty: z.coerce.number(),
  lowStockAt: z.coerce.number(),
  /** Used a day over the last two weeks. */
  dailyUse: z.coerce.number(),
  onOrder: z.coerce.number(),
  lastVendorId: z.string().nullable(),
});
export type MaterialNeed = z.infer<typeof Need>;

export interface StockOrderLine {
  materialId: string;
  name: string;
  unit: Unit;
  qty: number;
  /** What the store sent; null until it sends (and for vendor orders). */
  sentQty: number | null;
  /** What came; null while the order is open or on the way. */
  gotQty: number | null;
}

export interface StockOrder {
  id: string;
  number: number;
  outletId: string;
  /** The central store, or null when it went to a vendor. */
  fromOutletId: string | null;
  vendor: { id: string; name: string; phone: string | null } | null;
  /** sent: the store sent it and the outlet hasn't accepted it yet. */
  status: 'open' | 'sent' | 'done' | 'cancelled';
  note: string | null;
  placedBy: string;
  acceptedBy: string | null;
  /** Null: waiting for the owner's approval (orders placed by anyone but the owner). */
  approvedAt: string | null;
  approvedBy: string | null;
  createdAt: string;
  lines: StockOrderLine[];
}

const Lines = z
  .array(z.object({ materialId: z.uuid(), qty: z.number().positive('Enter a quantity') }))
  .min(1, 'Add what to order');

export const StockOrderInput = z
  .object({
    outletId: z.uuid(),
    fromOutletId: z.uuid().optional(),
    vendorId: z.uuid().optional(),
    note: z.string().trim().max(200).optional(),
    lines: Lines,
  })
  .refine((o) => (o.fromOutletId === undefined) !== (o.vendorId === undefined), {
    message: 'Pick who to order from',
  });
export type StockOrderInput = z.input<typeof StockOrderInput>;

/** The central store is an outlet that only holds stock. One per business. */
export async function createStore(db: Db, orgId: string, name: string): Promise<void> {
  const { error } = await db.from('outlets').insert({
    org_id: orgId,
    name: z.string().trim().min(1).max(60).parse(name),
    code: 'STORE',
    is_store: true,
  });
  if (error) {
    if (error.code === '23505') throw new Error('There is already a central store.');
    throw error;
  }
}

export async function fetchStockNeeds(db: Db, outletId: string): Promise<MaterialNeed[]> {
  const { data, error } = await db.rpc('stock_needs', { p_outlet: outletId });
  if (error) throw error;
  return z.array(Need).parse(data);
}

export async function placeStockOrder(db: Db, input: StockOrderInput): Promise<{ number: number }> {
  const p = StockOrderInput.parse(input);
  const { data, error } = await db.rpc('place_stock_order', { p: p as unknown as Json });
  if (error) throw error;
  return z.object({ number: z.number() }).parse(data);
}

/** The latest orders this outlet (or store) placed or was asked for. */
export async function listStockOrders(
  db: Db,
  { orgId, outletId, limit = 60 }: { orgId: string; outletId: string; limit?: number },
): Promise<StockOrder[]> {
  const id = z.uuid().parse(outletId);
  const { data, error } = await db
    .from('stock_orders')
    .select(
      'id, number, outlet_id, from_outlet_id, status, note, placed_by_name, accepted_by_name, approved_at, approved_by_name, created_at, vendors (id, name, phone), stock_order_lines (raw_material_id, qty, sent_qty, got_qty, raw_materials (name, unit))',
    )
    .eq('org_id', orgId)
    .or(`outlet_id.eq.${id},from_outlet_id.eq.${id}`)
    .order('number', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data.map((o) => ({
    id: o.id,
    number: o.number,
    outletId: o.outlet_id,
    fromOutletId: o.from_outlet_id,
    vendor: o.vendors,
    status: z.enum(['open', 'sent', 'done', 'cancelled']).parse(o.status),
    note: o.note,
    placedBy: o.placed_by_name,
    acceptedBy: o.accepted_by_name,
    approvedAt: o.approved_at,
    approvedBy: o.approved_by_name,
    createdAt: o.created_at,
    lines: o.stock_order_lines
      .map((l) => ({
        materialId: l.raw_material_id,
        name: l.raw_materials.name,
        unit: z.enum(UNITS).parse(l.raw_materials.unit),
        qty: l.qty,
        sentQty: l.sent_qty,
        gotQty: l.got_qty,
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  }));
}

/** The store sends an order: it leaves the store now and waits for the outlet to accept it. */
export async function sendStockOrder(
  db: Db,
  orderId: string,
  lines: { materialId: string; qty: number }[],
): Promise<void> {
  const { error } = await db.rpc('send_stock_order', { p: { orderId, lines } });
  if (error) throw error;
}

/** A vendor's order came: recorded as a purchase, and closed. */
export async function receiveStockOrder(
  db: Db,
  orderId: string,
  purchase: PurchaseInput,
): Promise<void> {
  const p = { orderId, purchase: PurchaseInput.parse(purchase) };
  const { error } = await db.rpc('receive_stock_order', { p: p as unknown as Json });
  if (error) throw error;
}

/** The owner approves an order, or turns it down (it is cancelled, with the reason). */
export async function approveStockOrder(
  db: Db,
  orderId: string,
  approve: boolean,
  reason?: string,
): Promise<void> {
  const { error } = await db.rpc('approve_stock_order', {
    p_order: z.uuid().parse(orderId),
    p_approve: approve,
    ...(reason ? { p_reason: reason } : {}),
  });
  if (error) throw error;
}

export async function cancelStockOrder(db: Db, orderId: string): Promise<void> {
  const { error } = await db.rpc('cancel_stock_order', { p_order: orderId });
  if (error) throw error;
}
