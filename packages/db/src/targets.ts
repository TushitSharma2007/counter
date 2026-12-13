// Weekly sales target: the owner sets each outlet's target for the week (from Sunday); each day
// is measured against a seventh of it, the week so far against all of it.
import { z } from 'zod';
import type { Db } from './client.ts';

const OutletTarget = z.object({
  outletId: z.uuid(),
  outletName: z.string(),
  weekStart: z.iso.date(),
  /** Set this week or carried from the last one; null when never set. */
  weekTargetPaise: z.number().int().nullable(),
  setThisWeek: z.boolean(),
  daySalesPaise: z.number().int(),
  weekSalesPaise: z.number().int(),
});
export type OutletTarget = z.infer<typeof OutletTarget>;

/** Each outlet the reader sees, on one business day. */
export async function fetchSalesTargets(
  db: Db,
  orgId: string,
  day: string,
): Promise<OutletTarget[]> {
  const { data, error } = await db.rpc('sales_targets_on', { p_org: orgId, p_day: day });
  if (error) throw error;
  return z.array(OutletTarget).parse(data);
}

export const TargetInput = z.object({
  orgId: z.uuid(),
  outletId: z.uuid(),
  weekStart: z.iso.date(),
  targetPaise: z.number().int().positive().max(100_000_000_000),
});
export type TargetInput = z.infer<typeof TargetInput>;

/** Sets (or changes) an outlet's target for a week. Owners only; the database checks. */
export async function setSalesTarget(db: Db, input: TargetInput): Promise<void> {
  const t = TargetInput.parse(input);
  const { error } = await db.from('sales_targets').upsert(
    {
      org_id: t.orgId,
      outlet_id: t.outletId,
      week_start: t.weekStart,
      target_paise: t.targetPaise,
    },
    { onConflict: 'outlet_id,week_start' },
  );
  if (error) throw error;
}
