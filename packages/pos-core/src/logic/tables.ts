// Tables at an outlet: naming them quickly, what is on each, and joining two tables' bills.
import type { Cart, CartLine } from './cart.ts';

export interface TableSpec {
  id: string;
  name: string;
  /** "Garden"; empty when the outlet has one room. */
  area: string;
  seats: number | null;
}

const MAX_AT_ONCE = 100;

/** "1-6, G1-G3, Bar" → 1 2 3 4 5 6 G1 G2 G3 Bar. Repeats are dropped, whatever the case. */
export function tableNames(typed: string): string[] {
  const names: string[] = [];
  for (const part of typed.split(',').map((p) => p.trim())) {
    const range = /^(\D*?)(\d{1,4})\s*-\s*(\D*?)(\d{1,4})$/.exec(part);
    const [, prefix = '', from = '', prefix2 = '', to = ''] = range ?? [];
    if (range && (prefix2 === '' || prefix2 === prefix) && Number(from) <= Number(to)) {
      for (let n = Number(from); n <= Number(to) && names.length < MAX_AT_ONCE; n += 1) {
        names.push(`${prefix}${String(n)}`);
      }
    } else if (part) names.push(part.slice(0, 20));
  }
  const seen = new Set<string>();
  return names
    .filter((n) => {
      const key = n.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, MAX_AT_ONCE);
}

/** Two names for the same table ("G1" and "g1 "). */
export function sameTable(a: string | null | undefined, b: string | null | undefined): boolean {
  return Boolean(a?.trim()) && a?.trim().toLowerCase() === b?.trim().toLowerCase();
}

/**
 * One bill for two tables. Same items add up; what the kitchen has stays sent. Discounts on single
 * items stay with them. The other table's bill discount is dropped (it was for that bill), and any
 * approval goes with it, as the bill has changed.
 */
export function joinCarts(into: Cart, from: Cart): Cart {
  const lines: CartLine[] = into.lines.map((line) => {
    const extra = from.lines.find((l) => l.key === line.key);
    if (!extra) return line;
    const note = line.note ?? extra.note;
    return { ...line, qty: line.qty + extra.qty, ...(note ? { note } : {}) };
  });
  for (const line of from.lines) if (!lines.some((l) => l.key === line.key)) lines.push(line);

  const sent = { ...into.sent };
  for (const [key, qty] of Object.entries(from.sent ?? {})) sent[key] = (sent[key] ?? 0) + qty;

  const joined: Cart = { ...into, lines, sent };
  if (!joined.customerPhone && from.customerPhone) {
    joined.customerPhone = from.customerPhone;
    if (from.customerName) joined.customerName = from.customerName;
  }
  delete joined.discountApprovedBy;
  return joined;
}
