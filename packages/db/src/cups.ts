// Cup closing: staff count cups at opening and closing on the counter, and mark cups thrown away.
// Sales take cups through recipes; the day's numbers go to the Cups tab of the outlet's sheet.
import { z } from 'zod';
import type { Db } from './client.ts';
import type { DeviceAuth } from './live.ts';

const deviceArgs = (device?: DeviceAuth) =>
  device
    ? { p_device: device.deviceId, ...(device.secret ? { p_secret: device.secret } : {}) }
    : {};

const CountSchema = z
  .object({ counted: z.number(), expected: z.number(), by: z.string().nullable(), at: z.string() })
  .nullable();

const OutletCupsSchema = z.object({
  day: z.string(),
  cups: z.array(
    z.object({
      materialId: z.string(),
      name: z.string(),
      stock: z.number(),
      opening: CountSchema,
      closing: CountSchema,
    }),
  ),
});
export type OutletCups = z.infer<typeof OutletCupsSchema>;
export type CupKind = 'opening' | 'closing';

/** The outlet's cups and today's counts, for the counter. */
export async function fetchOutletCups(
  db: Db,
  outletId: string,
  device?: DeviceAuth,
): Promise<OutletCups> {
  const { data, error } = await db.rpc('outlet_cups', {
    p_outlet: outletId,
    ...deviceArgs(device),
  });
  if (error) throw error;
  return OutletCupsSchema.parse(data);
}

export const CupCountInput = z.object({
  outletId: z.uuid(),
  kind: z.enum(['opening', 'closing']),
  counts: z
    .array(z.object({ materialId: z.uuid(), counted: z.number().int().min(0).max(100_000) }))
    .min(1),
  by: z.object({ membershipId: z.uuid().nullable(), name: z.string().max(60) }),
});
export type CupCountInput = z.infer<typeof CupCountInput>;

/** Stock becomes what was counted; the first count of the day keeps what Counter expected. */
export async function countCups(db: Db, input: CupCountInput, device?: DeviceAuth): Promise<void> {
  const { error } = await db.rpc('count_cups', {
    p: CupCountInput.parse(input),
    ...deviceArgs(device),
  });
  if (error) throw error;
}

export const CupWasteInput = z.object({
  outletId: z.uuid(),
  materialId: z.uuid(),
  qty: z.number().int().min(1).max(500),
  reason: z.string().trim().min(1, 'Say why they were thrown away.').max(120),
  /** Sending the same one twice (a retry) counts it once. */
  clientId: z.uuid(),
});
export type CupWasteInput = z.infer<typeof CupWasteInput>;

export async function wasteCups(db: Db, input: CupWasteInput, device?: DeviceAuth): Promise<void> {
  const { error } = await db.rpc('waste_cups', {
    p: CupWasteInput.parse(input),
    ...deviceArgs(device),
  });
  if (error) throw error;
}

const CupRowSchema = z.object({
  day: z.string(),
  cup: z.string(),
  lastNight: z.number(),
  fromStore: z.number(),
  openingExpected: z.number().nullable(),
  openingCounted: z.number().nullable(),
  sold: z.number(),
  wasted: z.number(),
  closingExpected: z.number().nullable(),
  closingCounted: z.number().nullable(),
});
export type CupRow = z.infer<typeof CupRowSchema>;
export const CupRows = z.array(CupRowSchema);

/** One row per day per cup (newest first), for the back office. */
export async function fetchCupReport(
  db: Db,
  outletId: string,
  from: string,
  to: string,
): Promise<CupRow[]> {
  const { data, error } = await db.rpc('cup_report', {
    p_outlet: outletId,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return CupRows.parse(data);
}
