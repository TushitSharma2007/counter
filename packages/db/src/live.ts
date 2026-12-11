// Running orders and their kitchen tickets (KOTs), live for every counter and kitchen screen at
// an outlet. Counters write through the outbox (outbox.ts); this reads and moves tickets along.
import type { Cart, KitchenStatus, Kot, RunningOrderHeader } from '@repo/pos-core';
import { z } from 'zod';
import type { Db } from './client.ts';

/** A registered device reading or acting (a counter tablet with its key, or a personal phone). */
export interface DeviceAuth {
  deviceId: string;
  secret?: string;
}

export interface LiveKot extends Kot {
  readyAt: string | null;
  servedAt: string | null;
}

/** An advance taken for the order, or given back. */
export interface LiveAdvance {
  id: string;
  kind: 'advance' | 'refund';
  mode: 'cash' | 'upi' | 'card';
  amountPaise: number;
  at: string;
}

export interface LiveOrder extends RunningOrderHeader {
  /** Once paid. */
  billNumber: string | null;
  kots: LiveKot[];
  advances: LiveAdvance[];
  /** The bill as the counter last saved it (items not sent yet, discounts). */
  draft: Cart | null;
}

const Person = z.object({ membershipId: z.string().nullable(), name: z.string() });
const Item = z.object({
  key: z.string(),
  itemId: z.string(),
  name: z.string(),
  variant: z.object({ id: z.string(), name: z.string() }).optional(),
  modifiers: z.array(z.object({ id: z.string(), name: z.string(), pricePaise: z.number() })),
  unitPaise: z.number(),
  taxRateBp: z.number(),
  qty: z.number(),
  note: z.string().optional(),
});
const DiscountSchema = z.union([
  z.object({ kind: z.literal('percent'), bp: z.number() }),
  z.object({ kind: z.literal('amount'), paise: z.number() }),
]);
const Approver = z.object({ membershipId: z.string(), name: z.string() });
const CartSchema = z.object({
  lines: z.array(
    Item.omit({ note: true }).extend({
      note: z.string().optional(),
      discount: DiscountSchema.optional(),
    }),
  ),
  orderType: z.enum(['counter', 'takeaway', 'dine_in', 'delivery']),
  customerPhone: z.string(),
  customerName: z.string().optional(),
  replacesOrderId: z.string().optional(),
  paymentMode: z.enum(['cash', 'upi', 'card', 'split']),
  table: z.string(),
  billDiscount: z.object({ discount: DiscountSchema, reason: z.string() }).optional(),
  discountApprovedBy: Approver.optional(),
  orderId: z.string().optional(),
  sent: z.record(z.string(), z.number()).optional(),
  channel: z.enum(['zomato', 'swiggy']).optional(),
  channelOrderId: z.string().optional(),
});
const LiveKotSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  deviceId: z.string(),
  deviceCode: z.string(),
  outletId: z.string(),
  businessDate: z.string(),
  seq: z.number(),
  createdAt: z.string(),
  createdBy: Person,
  items: z.array(Item),
  version: z.number(),
  cancelled: z.boolean(),
  changes: z.array(
    z.object({
      at: z.string(),
      by: Person,
      reason: z.string(),
      approvedBy: z.object({ membershipId: z.string(), name: z.string() }).optional(),
      removed: z.array(z.object({ key: z.string(), name: z.string(), qty: z.number() })),
    }),
  ),
  kitchenStatus: z.enum(['new', 'preparing', 'ready', 'served']),
  readyAt: z.string().nullable(),
  servedAt: z.string().nullable(),
});
const LiveOrderSchema = z.object({
  id: z.string(),
  outletId: z.string(),
  deviceId: z.string(),
  orderType: z.enum(['counter', 'takeaway', 'dine_in', 'delivery']),
  table: z.string().nullable(),
  customerPhone: z.string().nullable(),
  openedAt: z.string(),
  openedBy: Person,
  status: z.enum(['open', 'billed', 'cancelled']),
  cancelReason: z.string().nullable(),
  rev: z.number(),
  customerName: z.string().nullable().optional(),
  scheduledFor: z.string().nullable().optional(),
  note: z.string().nullable().optional(),
  channel: z.enum(['zomato', 'swiggy']).nullable().optional(),
  channelOrderId: z.string().nullable().optional(),
  billNumber: z.string().nullable(),
  kots: z.array(LiveKotSchema),
  advances: z
    .array(
      z.object({
        id: z.string(),
        kind: z.enum(['advance', 'refund']),
        mode: z.enum(['cash', 'upi', 'card']),
        amountPaise: z.number(),
        at: z.string(),
      }),
    )
    .default([]),
  // A draft that doesn't read (an older app) is ignored: the order rebuilds from its tickets.
  draft: CartSchema.nullable().optional().catch(null),
});

/** Open orders, and recent ones whose tickets are still in (or just out of) the kitchen. */
export async function fetchOutletLive(
  db: Db,
  outletId: string,
  device?: DeviceAuth,
): Promise<LiveOrder[]> {
  const { data, error } = await db.rpc('outlet_live', {
    p_outlet: outletId,
    ...(device
      ? { p_device: device.deviceId, ...(device.secret ? { p_secret: device.secret } : {}) }
      : {}),
  });
  if (error) throw error;
  return z
    .array(LiveOrderSchema)
    .parse(data)
    .map(({ cancelReason, draft, ...order }) => ({
      ...order,
      draft: draft ?? null,
      ...(cancelReason ? { cancelReason } : {}),
    }));
}

/** The kitchen moves a ticket along (or a step back, after a wrong tap). */
export async function setKotStatus(
  db: Db,
  kotId: string,
  status: KitchenStatus,
  device?: DeviceAuth,
): Promise<void> {
  const { error } = await db.rpc('set_kot_status', {
    p: { kotId, status, ...(device ? { deviceId: device.deviceId } : {}) },
    ...(device?.secret ? { p_secret: device.secret } : {}),
  });
  if (error) throw error;
}

/**
 * Calls `onChange` when a running order or KOT at this outlet changes. Needs a signed-in session
 * (a tablet whose cashier signed in offline polls instead). Returns the function that closes it.
 */
export function watchOutletLive(db: Db, outletId: string, onChange: () => void): () => void {
  const filter = `outlet_id=eq.${outletId}`;
  const channel = db
    .channel(`live:${outletId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'kots', filter }, onChange)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'running_orders', filter },
      onChange,
    )
    .subscribe();
  return () => {
    void db.removeChannel(channel);
  };
}
