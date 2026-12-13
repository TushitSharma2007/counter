// Weekly sales target: how far a day and a week are towards it.

/** The Sunday a business day ("2026-12-14") belongs to: "2026-12-13". */
export function weekStart(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

/** A day's share of the week's target. */
export function dayTarget(weekTargetPaise: number): number {
  return Math.round(weekTargetPaise / 7);
}

/** Whole per cent of the target reached; 0 when there is no target. */
export function percentOf(salesPaise: number, targetPaise: number | null): number {
  if (!targetPaise || targetPaise <= 0) return 0;
  return Math.floor((salesPaise / targetPaise) * 100);
}

/**
 * Where the week should be by the end of this day, so the owner sees ahead or behind:
 * by Tuesday (day 3 of 7), three sevenths of the target.
 */
export function weekPace(weekTargetPaise: number, day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return Math.round((weekTargetPaise * (d + 1)) / 7);
}
