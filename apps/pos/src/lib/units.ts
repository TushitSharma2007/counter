// Stock is kept in grams, millilitres and pieces; people buy and count in kilos and litres.
import type { Unit } from '@repo/db';
import { formatINR } from '@repo/ui';

const BIG: Record<Unit, { label: string; factor: number }> = {
  g: { label: 'kg', factor: 1000 },
  ml: { label: 'L', factor: 1000 },
  pc: { label: 'pcs', factor: 1 },
};
const SMALL: Record<Unit, string> = { g: 'g', ml: 'ml', pc: 'pcs' };

/** "kg", "L" or "pcs": what purchases and counts are entered in. */
export const bigUnit = (unit: Unit): string => BIG[unit].label;
export const smallUnit = (unit: Unit): string => SMALL[unit];

/** Kilos or litres typed in, to grams or millilitres stored. */
export const fromBig = (value: number, unit: Unit): number => value * BIG[unit].factor;
export const toBig = (qty: number, unit: Unit): number => qty / BIG[unit].factor;

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** 18500 g -> "18.5 kg", 750 ml -> "750 ml", 12 pc -> "12 pcs". */
export function formatQty(qty: number, unit: Unit): string {
  if (unit !== 'pc' && Math.abs(qty) >= 1000)
    return `${number.format(qty / 1000)} ${BIG[unit].label}`;
  return `${number.format(qty)} ${SMALL[unit]}`;
}

/** What one kilo, litre or piece costs: "₹1,200/kg". */
export function costLabel(costPaisePerUnit: number, unit: Unit): string {
  if (costPaisePerUnit === 0) return 'No cost yet';
  return `${formatINR(Math.round(costPaisePerUnit * BIG[unit].factor))}/${BIG[unit].label}`;
}

/** Cost of a recipe, in paise. */
export function recipeCost(
  lines: { materialId: string; qty: number }[],
  costs: Map<string, number>,
): number {
  return Math.round(lines.reduce((sum, l) => sum + l.qty * (costs.get(l.materialId) ?? 0), 0));
}
