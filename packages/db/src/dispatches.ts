// Dispatches from the central store: they wait "on the way" until the outlet accepts them on the
// counter, with what actually came. Running low: less than 30% left of what the store last sent.
import { z } from 'zod';
import type { Db } from './client.ts';
import type { DeviceAuth } from './live.ts';
import { UNITS } from './inventory.ts';

const deviceArgs = (device?: DeviceAuth) =>
  device
    ? { p_device: device.deviceId, ...(device.secret ? { p_secret: device.secret } : {}) }
    : {};

const RunningLowSchema = z.object({
  materialId: z.string(),
  name: z.string(),
  unit: z.enum(UNITS),
  sentQty: z.coerce.number(),
  sentAt: z.string(),
  leftQty: z.coerce.number(),
});

const CounterStockSchema = z.object({
  incoming: z.array(
    z.object({
      id: z.string(),
      number: z.number(),
      sentAt: z.string(),
      note: z.string().nullable(),
      lines: z.array(
        z.object({
          materialId: z.string(),
          name: z.string(),
          unit: z.enum(UNITS),
          qty: z.coerce.number(),
        }),
      ),
    }),
  ),
  runningLow: z.array(RunningLowSchema),
  /** Set when the owner has locked this outlet: no billing until it is unlocked. */
  lock: z
    .object({ at: z.string(), by: z.string().nullable(), note: z.string().nullable() })
    .nullish(),
});
export type CounterStock = z.infer<typeof CounterStockSchema>;
export type Dispatch = CounterStock['incoming'][number];
export type RunningLow = z.infer<typeof RunningLowSchema>;

/** Dispatches on the way to this outlet, and what is running low here. */
export async function fetchCounterStock(
  db: Db,
  outletId: string,
  device?: DeviceAuth,
): Promise<CounterStock> {
  const { data, error } = await db.rpc('counter_stock', {
    p_outlet: z.uuid().parse(outletId),
    ...deviceArgs(device),
  });
  if (error) throw error;
  return CounterStockSchema.parse(data);
}

export const AcceptDispatchInput = z.object({
  orderId: z.uuid(),
  /** What came of each line; a line left out came as sent. */
  lines: z.array(z.object({ materialId: z.uuid(), qty: z.number().min(0).max(10_000_000) })),
  by: z.object({ name: z.string().trim().min(1).max(120) }),
});
export type AcceptDispatchInput = z.infer<typeof AcceptDispatchInput>;

/** The outlet accepts a dispatch. Anything short is the store's loss. */
export async function acceptDispatch(
  db: Db,
  input: AcceptDispatchInput,
  device?: DeviceAuth,
): Promise<void> {
  const { error } = await db.rpc('accept_stock_order', {
    p: AcceptDispatchInput.parse(input),
    ...deviceArgs(device),
  });
  if (error) throw error;
}

const StoreRunningLowSchema = z.array(
  RunningLowSchema.extend({ outletId: z.string(), outletName: z.string() }),
);
export type StoreRunningLow = z.infer<typeof StoreRunningLowSchema>[number];

/** Every outlet running low on what the store sends it. */
export async function fetchStoreRunningLow(db: Db, storeId: string): Promise<StoreRunningLow[]> {
  const { data, error } = await db.rpc('store_running_low', { p_store: z.uuid().parse(storeId) });
  if (error) throw error;
  return StoreRunningLowSchema.parse(data);
}

const DestinationsSchema = z.array(
  z.object({ id: z.string(), name: z.string(), code: z.string() }),
);
export type StoreDestination = z.infer<typeof DestinationsSchema>[number];

/** The outlets the store sends to (store staff read no outlet but the store). */
export async function fetchStoreDestinations(db: Db, storeId: string): Promise<StoreDestination[]> {
  const { data, error } = await db.rpc('store_destinations', { p_store: z.uuid().parse(storeId) });
  if (error) throw error;
  return DestinationsSchema.parse(data);
}
