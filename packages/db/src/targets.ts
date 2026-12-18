// Sales targets: the owner sets each outlet's target for the week (from Sunday), and can set one
// day's own target (a busy Saturday). A day is measured against its own target, else a seventh
// of the week's; the week so far against all of the week's.
import { z } from 'zod';
import type { Db } from './client.ts';

const OutletTarget = z.object({
  outletId: z.uuid(),
  outletName: z.string(),
  weekStart: z.iso.date(),
  /** Set this week or carried from the last one; null when never set. */
  weekTargetPaise: z.number().int().nullable(),
  setThisWeek: z.boolean(),
  /** The day's own target; null when the day uses a seventh of the week's. */
  dayTargetPaise: z.number().int().nullable().default(null),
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

export const DayTargetInput = z.object({
  orgId: z.uuid(),
  outletId: z.uuid(),
  day: z.iso.date(),
  /** Null takes the day's own target away: it goes back to a seventh of the week's. */
  targetPaise: z.number().int().positive().max(100_000_000_000).nullable(),
});
export type DayTargetInput = z.infer<typeof DayTargetInput>;

/** Sets, changes or removes an outlet's target for one day. Owners only; the database checks. */
export async function setDayTarget(db: Db, input: DayTargetInput): Promise<void> {
  const t = DayTargetInput.parse(input);
  if (t.targetPaise === null) {
    const { error } = await db
      .from('day_targets')
      .delete()
      .eq('outlet_id', t.outletId)
      .eq('day', t.day);
    if (error) throw error;
    return;
  }
  const { error } = await db
    .from('day_targets')
    .upsert(
      { org_id: t.orgId, outlet_id: t.outletId, day: t.day, target_paise: t.targetPaise },
      { onConflict: 'outlet_id,day' },
    );
  if (error) throw error;
}
