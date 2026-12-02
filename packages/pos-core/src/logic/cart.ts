// The bill being built at the counter. A pure reducer, so it is easy to test and to persist.
import {
  computeBill,
  discountAmount,
  type BillTotals,
  type Discount,
  type TaxSettings,
} from './bill.ts';

export type OrderType = 'counter' | 'takeaway' | 'dine_in' | 'delivery';
// No khata (credit) in this product: bills are paid in full at the counter.
export type PaymentMode = 'cash' | 'upi' | 'card' | 'split';

export interface Modifier {
  id: string;
  name: string;
  pricePaise: number;
}

export interface CartLine {
  /** Same item + variant + modifiers = same key, so repeats add up on one line. */
  key: string;
  itemId: string;
  name: string;
  variant?: { id: string; name: string };
  modifiers: Modifier[];
  /** One unit, including variant and modifiers. */
  unitPaise: number;
  taxRateBp: number;
  qty: number;
  /** For whoever makes it: "less sugar", "no ice". */
  note?: string;
  discount?: Discount;
}

export interface BillDiscount {
  discount: Discount;
  reason: string;
}

/** A manager who approved a discount above the cashier's limit (PIN checked on the device). */
export interface Approver {
  membershipId: string;
  name: string;
}

export interface Cart {
  lines: CartLine[];
  orderType: OrderType;
  /** Loyalty / customer phone: digits only, at most 10. */
  customerPhone: string;
  paymentMode: PaymentMode;
  /** Dine-in table, as the café names them ("4", "T4", "Garden 2"). */
  table: string;
  billDiscount?: BillDiscount;
  discountApprovedBy?: Approver;
}

export const EMPTY_CART: Cart = {
  lines: [],
  orderType: 'counter',
  customerPhone: '',
  paymentMode: 'cash',
  table: '',
};

export type CartAction =
  | { type: 'add'; line: Omit<CartLine, 'key' | 'qty'>; qty?: number }
  | { type: 'increment'; key: string }
  | { type: 'decrement'; key: string }
  | { type: 'remove'; key: string }
  | { type: 'clear' }
  | { type: 'restore'; cart: Cart }
  | { type: 'orderType'; value: OrderType }
  | { type: 'customerPhone'; value: string }
  | { type: 'paymentMode'; value: PaymentMode }
  | { type: 'table'; value: string }
  | { type: 'lineNote'; key: string; note: string }
  | { type: 'lineDiscount'; key: string; discount: Discount | null }
  | { type: 'billDiscount'; value: BillDiscount | null }
  | { type: 'discountApproval'; approver: Approver | null };

export function lineKey(line: Pick<CartLine, 'itemId' | 'variant' | 'modifiers'>): string {
  const mods = line.modifiers
    .map((m) => m.id)
    .sort()
    .join('+');
  return [line.itemId, line.variant?.id ?? '', mods].join('|');
}

export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'add': {
      const key = lineKey(action.line);
      const qty = action.qty ?? 1;
      const existing = cart.lines.some((l) => l.key === key);
      return {
        ...cart,
        lines: existing
          ? cart.lines.map((l) => (l.key === key ? { ...l, qty: l.qty + qty } : l))
          : [...cart.lines, { ...action.line, key, qty }],
      };
    }
    case 'increment':
      return {
        ...cart,
        lines: cart.lines.map((l) => (l.key === action.key ? { ...l, qty: l.qty + 1 } : l)),
      };
    case 'decrement':
      return {
        ...cart,
        lines: cart.lines
          .map((l) => (l.key === action.key ? { ...l, qty: l.qty - 1 } : l))
          .filter((l) => l.qty > 0),
      };
    case 'remove':
      return { ...cart, lines: cart.lines.filter((l) => l.key !== action.key) };
    case 'clear':
      return { ...EMPTY_CART, orderType: cart.orderType };
    case 'restore':
      return action.cart;
    case 'orderType':
      return { ...cart, orderType: action.value };
    case 'customerPhone':
      return { ...cart, customerPhone: action.value.replace(/\D/g, '').slice(-10) };
    case 'paymentMode':
      return { ...cart, paymentMode: action.value };
    case 'table':
      return { ...cart, table: action.value.slice(0, 20) };
    case 'lineNote': {
      const note = action.note.slice(0, 140);
      return {
        ...cart,
        lines: cart.lines.map((l) => {
          if (l.key !== action.key) return l;
          return note.trim() ? { ...l, note } : without(l, 'note');
        }),
      };
    }
    case 'lineDiscount':
      return withoutApproval({
        ...cart,
        lines: cart.lines.map((l) => {
          if (l.key !== action.key) return l;
          return action.discount ? { ...l, discount: action.discount } : without(l, 'discount');
        }),
      });
    case 'billDiscount': {
      return withoutApproval(
        action.value ? { ...cart, billDiscount: action.value } : without(cart, 'billDiscount'),
      );
    }
    case 'discountApproval': {
      return action.approver
        ? { ...cart, discountApprovedBy: action.approver }
        : without(cart, 'discountApprovedBy');
    }
  }
}

/** Any change to a discount needs approving again. */
function withoutApproval(cart: Cart): Cart {
  return without(cart, 'discountApprovedBy');
}

/** A copy without an optional field (not set to undefined, so the cart stays plain JSON). */
function without<T extends object>(value: T, key: keyof T): T {
  return Object.fromEntries(Object.entries(value).filter(([k]) => k !== key)) as T;
}

/** The cart's bill: line discounts worked out on each line, then the bill discount shared. */
export function cartTotals(cart: Cart, tax: TaxSettings): BillTotals {
  return computeBill(
    cart.lines.map((l) => ({
      unitPaise: l.unitPaise,
      qty: l.qty,
      taxRateBp: l.taxRateBp,
      discountPaise: l.discount ? discountAmount(l.discount, l.unitPaise * l.qty) : 0,
    })),
    tax,
    cart.billDiscount?.discount,
  );
}

export function itemCount(cart: Cart): number {
  return cart.lines.reduce((sum, l) => sum + l.qty, 0);
}
