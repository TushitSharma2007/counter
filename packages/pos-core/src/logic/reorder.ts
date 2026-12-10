// How much of a material to order.

export interface StockNeed {
  unit: 'g' | 'ml' | 'pc';
  /** In stock now. Below zero means more was sold than recorded in: treated as none. */
  qty: number;
  /** Warn when there is this much or less. */
  lowStockAt: number;
  /** Used a day, lately. */
  dailyUse: number;
  /** Already ordered and not here yet. */
  onOrder: number;
}

/**
 * Enough to last `days` and still be at the warning level, less what is here or on its way.
 * Rounded up to 100 g, 100 ml or a whole piece.
 */
export function toOrder(need: StockNeed, days: number): number {
  const short =
    need.lowStockAt + need.dailyUse * days - Math.max(0, need.qty) - Math.max(0, need.onOrder);
  if (short <= 0) return 0;
  const step = need.unit === 'pc' ? 1 : 100;
  // Guards against 300.00000001 becoming 400.
  return Math.ceil(Number((short / step).toFixed(6))) * step;
}
