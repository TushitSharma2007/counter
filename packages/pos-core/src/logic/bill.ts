// Bill totals and GST (CLAUDE.md §7, §11). Integer paise in, integer paise out.

/**
 * A business's GST setting. 'regular': tax invoice with CGST/SGST. 'composition': bill of supply,
 * no tax charged. 'unregistered': no GST registration, a plain bill with no tax and no GST wording.
 */
export type OrgGstScheme = 'regular' | 'composition' | 'unregistered';

export const ORG_GST_SCHEMES: readonly OrgGstScheme[] = ['regular', 'composition', 'unregistered'];

export interface TaxSettings {
  /**
   * The business's setting, or 'platform': sold through Zomato or Swiggy, who pay the GST (see
   * channel.ts). Tax is charged only on 'regular'.
   */
  gstScheme: OrgGstScheme | 'platform';
  /** Menu prices already include GST (the default for cafés). */
  pricesIncludeTax: boolean;
  /** Work out tax on each line and add up, or on each rate's total once. */
  rounding: 'line' | 'bill';
}

export const DEFAULT_TAX: TaxSettings = {
  gstScheme: 'regular',
  pricesIncludeTax: true,
  rounding: 'bill',
};

export interface BillLineInput {
  /** Price of one unit as listed on the menu, including modifiers. */
  unitPaise: number;
  qty: number;
  /** GST rate in basis points: 500 = 5%. */
  taxRateBp: number;
  /** Discount on this line alone, in paise (at most the line's amount). */
  discountPaise?: number;
}

/** A discount as the cashier gives it: a percentage (in basis points) or a rupee amount. */
export type Discount = { kind: 'percent'; bp: number } | { kind: 'amount'; paise: number };

/** Cashiers may give up to this much off a bill on their own; more needs a manager. */
export const DISCOUNT_LIMIT_BP = 1_000;

/** What a discount comes to on an amount, never more than the amount. */
export function discountAmount(discount: Discount, base: number): number {
  const raw =
    discount.kind === 'percent' ? Math.round((base * discount.bp) / 10_000) : discount.paise;
  if (!Number.isSafeInteger(raw) || raw < 0) throw new RangeError('A discount can’t be negative');
  return Math.min(raw, base);
}

/** True when a discount is more than a cashier may give without a manager. */
export function discountNeedsApproval(
  totals: Pick<BillTotals, 'itemTotalPaise' | 'discountPaise'>,
  role: string,
): boolean {
  if (role === 'owner' || role === 'manager') return false;
  return totals.discountPaise * 10_000 > totals.itemTotalPaise * DISCOUNT_LIMIT_BP;
}

/**
 * Shares a bill discount across lines in proportion to what each comes to, so every GST rate's
 * taxable value goes down by its fair part. Whole paise; leftovers go to the largest remainders.
 */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum === 0 || total === 0) return weights.map(() => 0);
  const exact = weights.map((w) => (total * w) / sum);
  const shares = exact.map(Math.floor);
  let left = total - shares.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left === 0) break;
    shares[i] = (shares[i] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

export interface TaxGroup {
  rateBp: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
}

export interface BillTotals {
  /** Sum of line amounts at menu prices. */
  itemTotalPaise: number;
  /** Line discounts plus the bill discount. */
  discountPaise: number;
  /** Each line's whole discount (its own plus its share of the bill's), in line order. */
  lineDiscountsPaise: number[];
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  taxGroups: TaxGroup[];
  /** Added to reach a whole rupee; between -50 and +49 paise. */
  roundOffPaise: number;
  totalPaise: number;
}

function assertPaise(value: number, what: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${what} must be whole paise, got ${value}`);
  }
}

/** Tax contained in an amount that already includes it. */
function taxInside(amount: number, rateBp: number): number {
  return amount - Math.round((amount * 10_000) / (10_000 + rateBp));
}

/** Tax to add on top of an amount. */
function taxOnTop(amount: number, rateBp: number): number {
  return Math.round((amount * rateBp) / 10_000);
}

export function computeBill(
  lines: BillLineInput[],
  settings: TaxSettings = DEFAULT_TAX,
  billDiscount?: Discount,
): BillTotals {
  const byRate = new Map<number, { amount: number; tax: number }>();

  const gross = lines.map((line) => {
    assertPaise(line.unitPaise, 'unitPaise');
    if (!Number.isSafeInteger(line.qty) || line.qty <= 0) {
      throw new RangeError('qty must be a positive whole number');
    }
    return line.unitPaise * line.qty;
  });
  const own = lines.map((line, i) => {
    const d = line.discountPaise ?? 0;
    assertPaise(d, 'discountPaise');
    return Math.min(d, gross[i] ?? 0);
  });
  const net = gross.map((g, i) => g - (own[i] ?? 0));
  const netTotal = net.reduce((a, b) => a + b, 0);
  const shares = allocate(billDiscount ? discountAmount(billDiscount, netTotal) : 0, net);
  const lineDiscountsPaise = own.map((d, i) => d + (shares[i] ?? 0));

  for (const [i, line] of lines.entries()) {
    const amount = (net[i] ?? 0) - (shares[i] ?? 0);
    const rate = settings.gstScheme === 'regular' ? line.taxRateBp : 0;
    const group = byRate.get(rate) ?? { amount: 0, tax: 0 };
    group.amount += amount;
    if (settings.rounding === 'line') {
      group.tax += settings.pricesIncludeTax ? taxInside(amount, rate) : taxOnTop(amount, rate);
    }
    byRate.set(rate, group);
  }

  const taxGroups: TaxGroup[] = [];
  let netPaise = 0;
  let taxPaise = 0;

  for (const [rateBp, group] of [...byRate].sort(([a], [b]) => a - b)) {
    let tax = group.tax;
    if (settings.rounding === 'bill') {
      tax = settings.pricesIncludeTax
        ? taxInside(group.amount, rateBp)
        : taxOnTop(group.amount, rateBp);
    }
    netPaise += group.amount;
    taxPaise += tax;
    if (rateBp > 0) {
      // Split evenly; an odd paisa goes to CGST.
      const sgst = Math.floor(tax / 2);
      taxGroups.push({
        rateBp,
        taxablePaise: settings.pricesIncludeTax ? group.amount - tax : group.amount,
        cgstPaise: tax - sgst,
        sgstPaise: sgst,
      });
    }
  }

  const itemTotalPaise = gross.reduce((a, b) => a + b, 0);
  const beforeRound = settings.pricesIncludeTax ? netPaise : netPaise + taxPaise;
  const totalPaise = Math.round(beforeRound / 100) * 100;

  return {
    itemTotalPaise,
    discountPaise: itemTotalPaise - netPaise,
    lineDiscountsPaise,
    taxablePaise: settings.pricesIncludeTax ? netPaise - taxPaise : netPaise,
    cgstPaise: taxGroups.reduce((sum, g) => sum + g.cgstPaise, 0),
    sgstPaise: taxGroups.reduce((sum, g) => sum + g.sgstPaise, 0),
    taxGroups,
    roundOffPaise: totalPaise - beforeRound,
    totalPaise,
  };
}

/** Change to hand back for a cash payment; negative means the customer still owes that much. */
export function cashChange(totalPaise: number, tenderedPaise: number): number {
  assertPaise(totalPaise, 'totalPaise');
  assertPaise(tenderedPaise, 'tenderedPaise');
  return tenderedPaise - totalPaise;
}
