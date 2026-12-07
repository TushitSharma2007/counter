// Running orders and their kitchen tickets (KOTs), live for every counter and kitchen screen at
// an outlet. Counters write through the outbox (outbox.ts); this reads and moves tickets along.
import type { KitchenStatus, Kot, RunningOrderHeader } from '@repo/pos-core';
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

export interface LiveOrder extends RunningOrderHeader {
  /** Once paid. */
  billNumber: string | null;
  kots: LiveKot[];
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
  billNumber: z.string().nullable(),
  kots: z.array(LiveKotSchema),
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
    .map(({ cancelReason, ...order }) => ({
      ...order,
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
