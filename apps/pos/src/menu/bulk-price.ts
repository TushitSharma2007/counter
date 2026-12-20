/** The new price after a % or ₹ change, as the database works it out. */
export function bulkPrice(paise: number, change: { pct?: number; stepPaise?: number }): number {
  if (change.pct !== undefined)
    return Math.max(0, Math.round((paise * (100 + change.pct)) / 10000) * 100);
  if (change.stepPaise !== undefined) return Math.max(0, paise + change.stepPaise);
  return paise;
}
