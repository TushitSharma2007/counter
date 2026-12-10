// One table, several bills: who pays for which items. (Paying one bill in several ways is a split
// payment, in the pay dialog, not this.)
import { allocate, discountAmount } from './bill.ts';
import type { Cart, CartLine } from './cart.ts';

/** How many of each bill line each person takes: by line key, one number per person. */
export type SplitPlan = Record<string, number[]>;

/** Not on anyone's bill yet, by line key. */
export function leftToSplit(cart: Cart, plan: SplitPlan): Record<string, number> {
  return Object.fromEntries(
    cart.lines.map((l) => [l.key, l.qty - (plan[l.key] ?? []).reduce((a, b) => a + b, 0)]),
  );
}

/**
 * A bill per person. Percentages come off each bill; a rupee discount is shared in proportion, so
 * together they come to the same discount. The first bill keeps the order (its kitchen tickets and
 * the customer's number); the others are new bills at the same table.
 */
export function splitCart(cart: Cart, plan: SplitPlan, people: number): Cart[] {
  if (Object.values(leftToSplit(cart, plan)).some((left) => left !== 0)) {
    throw new RangeError('Every item must be on someone’s bill');
  }
  const lines = new Map<string, CartLine[]>();
  for (const line of cart.lines) {
    const qty = Array.from({ length: people }, (_, i) => plan[line.key]?.[i] ?? 0);
    const rupeesOff = line.discount?.kind === 'amount' ? allocate(line.discount.paise, qty) : null;
    lines.set(
      line.key,
      qty.map((q, i) => ({
        ...line,
        qty: q,
        ...(rupeesOff ? { discount: { kind: 'amount' as const, paise: rupeesOff[i] ?? 0 } } : {}),
      })),
    );
  }
  const parts = Array.from({ length: people }, (_, i) =>
    cart.lines.flatMap((l) => {
      const mine = lines.get(l.key)?.[i];
      return mine && mine.qty > 0 ? [mine] : [];
    }),
  );
  if (parts.some((p) => p.length === 0)) throw new RangeError('Everyone needs at least one item');

  const off = cart.billDiscount;
  const shares =
    off?.discount.kind === 'amount' ? allocate(off.discount.paise, parts.map(netOf)) : null;

  return parts.map((mine, i) => {
    const part: Cart = {
      lines: mine,
      orderType: cart.orderType,
      customerPhone: i === 0 ? cart.customerPhone : '',
      paymentMode: cart.paymentMode,
      table: cart.table,
    };
    if (off) {
      part.billDiscount = shares
        ? { reason: off.reason, discount: { kind: 'amount', paise: shares[i] ?? 0 } }
        : off;
    }
    if (cart.discountApprovedBy) part.discountApprovedBy = cart.discountApprovedBy;
    if (i === 0) {
      if (cart.customerName) part.customerName = cart.customerName;
      if (cart.orderId) part.orderId = cart.orderId;
      if (cart.sent) part.sent = cart.sent;
      if (cart.replacesOrderId) part.replacesOrderId = cart.replacesOrderId;
    }
    return part;
  });
}

function netOf(lines: CartLine[]): number {
  return lines.reduce((sum, l) => {
    const gross = l.unitPaise * l.qty;
    return sum + gross - (l.discount ? discountAmount(l.discount, gross) : 0);
  }, 0);
}
