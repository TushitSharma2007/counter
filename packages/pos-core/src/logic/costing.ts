// What a drink costs to make, and what it earns (docs/PARITY_PLAN.md §5, inventory v2). Costs
// come from recipes (materials × their latest purchase price); earnings are the price without
// GST, because GST collected isn't the café's money.

import type { OrgGstScheme } from './bill.ts';

export interface CostLine {
  materialId: string;
  qty: number;
}

/** A recipe line as stored: for an item (all sizes or one size) or for an add-on. */
export interface StoredRecipeLine extends CostLine {
  itemId: string | null;
  variantId: string | null;
  modifierId: string | null;
}

export type RecipeTarget = { itemId: string; variantId: string | null } | { modifierId: string };

/** The lines a target was given itself. */
export function ownLines<T extends StoredRecipeLine>(
  lines: readonly T[],
  target: RecipeTarget,
): T[] {
  return lines.filter((l) =>
    'modifierId' in target
      ? l.modifierId === target.modifierId
      : l.itemId === target.itemId && l.variantId === target.variantId,
  );
}

/**
 * The lines a sale actually uses, as the database does: a size with its own recipe uses that,
 * otherwise the item's (all sizes) recipe.
 */
export function usedLines<T extends StoredRecipeLine>(
  lines: readonly T[],
  target: RecipeTarget,
): { lines: T[]; inherited: boolean } {
  const own = ownLines(lines, target);
  if ('modifierId' in target || target.variantId === null || own.length > 0) {
    return { lines: own, inherited: false };
  }
  const base = ownLines(lines, { itemId: target.itemId, variantId: null });
  return { lines: base, inherited: base.length > 0 };
}

/** Cost of a recipe, in paise (unrounded: a shot of espresso can cost ₹11.37). */
export function recipeCostExact(
  lines: readonly CostLine[],
  costPaisePerUnit: ReadonlyMap<string, number>,
): number {
  return lines.reduce((sum, l) => sum + l.qty * (costPaisePerUnit.get(l.materialId) ?? 0), 0);
}

/** Cost of a recipe, to the paisa. */
export function recipeCost(
  lines: readonly CostLine[],
  costPaisePerUnit: ReadonlyMap<string, number>,
): number {
  return Math.round(recipeCostExact(lines, costPaisePerUnit));
}

export interface TaxSetting {
  gstScheme: OrgGstScheme;
  pricesIncludeTax: boolean;
}

/**
 * What the café keeps of a price, before costs: GST taken out when menu prices include it. On
 * composition the café pays its tax on turnover separately, and with no registration it charges
 * none, so the whole price is counted.
 */
export function priceWithoutGst(pricePaise: number, taxRateBp: number, tax: TaxSetting): number {
  if (tax.gstScheme !== 'regular' || !tax.pricesIncludeTax || taxRateBp <= 0) {
    return pricePaise;
  }
  return Math.round((pricePaise * 10_000) / (10_000 + taxRateBp));
}

/** Above this share of the price, a drink is costing too much to make. Cafés aim for 25–35%. */
export const FOOD_COST_WARN = 0.35;

export interface Margin {
  profitPaise: number;
  /** Cost as a share of the price without GST; null when there's no price. */
  foodCost: number | null;
  /** Food cost above FOOD_COST_WARN, or making a loss. */
  tooHigh: boolean;
}

export function margin(revenuePaise: number, costPaise: number): Margin {
  const foodCost = revenuePaise > 0 ? costPaise / revenuePaise : null;
  return {
    profitPaise: revenuePaise - costPaise,
    foodCost,
    tooHigh: foodCost === null ? costPaise > 0 : foodCost > FOOD_COST_WARN,
  };
}

/** "28%" */
export function percent(share: number): string {
  return `${String(Math.round(share * 100))}%`;
}

export interface BatchPlan {
  /** Each input, scaled to the amount being made (rounded to 0.001, as the database stores it). */
  uses: CostLine[];
  /** What those inputs cost today, to the paisa. */
  costPaise: number;
  /** Cost per gram, millilitre or piece of what is made (unrounded). */
  unitCostPaise: number;
}

/**
 * Making `made` of something whose batch recipe (`lines`) makes `batchYield`: the inputs it takes
 * and what it costs. Mirrors public.record_production.
 */
export function planBatch(
  lines: readonly CostLine[],
  batchYield: number,
  made: number,
  costPaisePerUnit: ReadonlyMap<string, number>,
): BatchPlan {
  if (!(batchYield > 0) || !(made > 0)) return { uses: [], costPaise: 0, unitCostPaise: 0 };
  const scale = made / batchYield;
  const uses = lines
    .map((l) => ({ materialId: l.materialId, qty: Math.round(l.qty * scale * 1000) / 1000 }))
    .filter((l) => l.qty > 0);
  const exact = recipeCostExact(uses, costPaisePerUnit);
  return { uses, costPaise: Math.round(exact), unitCostPaise: exact / made };
}
