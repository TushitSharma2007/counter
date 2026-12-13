// The bill being built at the counter. A pure reducer, so it is easy to test and to persist.
import {
  computeBill,
  discountAmount,
  type BillTotals,
  type Discount,
  type TaxSettings,
} from './bill.ts';
import { billTax, type Channel } from './channel.ts';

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
  /** A loyalty reward given free: always its own ₹0 line of one, linked to the reward. */
  reward?: { id: string; code: string };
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
  /** The customer's name, when typed (needed for a due or a delivery). */
  customerName?: string;
  /** Re-billing a voided bill with changes: the bill this one replaces. */
  replacesOrderId?: string;
  paymentMode: PaymentMode;
  /** Dine-in table, as the café names them ("4", "T4", "Garden 2"). */
  table: string;
  billDiscount?: BillDiscount;
  discountApprovedBy?: Approver;
  /** Set once anything is sent to the kitchen: the running order (and later the bill) id. */
  orderId?: string;
  /** Quantities already on kitchen tickets (KOTs), by line. These can't be taken off here. */
  sent?: Record<string, number>;
  /** Came through a delivery platform: its prices, no GST here, and paid by the platform later. */
  channel?: Channel;
  /** Their order ID, as the platform's own screen shows it. */
  channelOrderId?: string;
}

export const EMPTY_CART: Cart = {
  lines: [],
  orderType: 'takeaway',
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
  /** After paying or sending a running order away: an empty bill, whatever was on it. */
  | { type: 'reset' }
  /** These quantities just went to the kitchen on a KOT for this order. */
  | { type: 'sent'; orderId: string; items: { key: string; qty: number }[] }
  /** Sent quantities taken off their tickets (with a reason, elsewhere): off the bill too. */
  | { type: 'unsend'; key: string; qty: number }
  | { type: 'restore'; cart: Cart }
  | { type: 'orderType'; value: OrderType }
  /** Switch to a platform (or back to the café's own), with the lines at that price list. */
  | { type: 'channel'; channel: Channel | null; lines: CartLine[] }
  | { type: 'channelOrderId'; value: string }
  | { type: 'customerPhone'; value: string }
  | { type: 'customerName'; value: string }
  | { type: 'paymentMode'; value: PaymentMode }
  | { type: 'table'; value: string }
  | { type: 'lineNote'; key: string; note: string }
  | { type: 'lineDiscount'; key: string; discount: Discount | null }
  | { type: 'billDiscount'; value: BillDiscount | null }
  | { type: 'discountApproval'; approver: Approver | null };

export function lineKey(
  line: Pick<CartLine, 'itemId' | 'variant' | 'modifiers' | 'reward'>,
): string {
  const mods = line.modifiers
    .map((m) => m.id)
    .sort()
    .join('+');
  const key = [line.itemId, line.variant?.id ?? '', mods].join('|');
  return line.reward ? `${key}|reward:${line.reward.id}` : key;
}

export function cartReducer(cart: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'add': {
      const key = lineKey(action.line);
      const qty = action.qty ?? 1;
      const existing = cart.lines.some((l) => l.key === key);
      // A reward is one free item, once.
      if (action.line.reward) {
        if (existing) return cart;
        return { ...cart, lines: [...cart.lines, { ...action.line, unitPaise: 0, key, qty: 1 }] };
      }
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
        lines: cart.lines.map((l) =>
          l.key === action.key && !l.reward ? { ...l, qty: l.qty + 1 } : l,
        ),
      };
    case 'decrement': {
      // What the kitchen has a ticket for comes off only through a KOT change.
      const line = cart.lines.find((l) => l.key === action.key);
      if (!line || line.qty <= sentQty(cart, action.key)) return cart;
      return {
        ...cart,
        lines: cart.lines
          .map((l) => (l.key === action.key ? { ...l, qty: l.qty - 1 } : l))
          .filter((l) => l.qty > 0),
      };
    }
    case 'remove': {
      const sent = sentQty(cart, action.key);
      if (sent > 0) {
        return {
          ...cart,
          lines: cart.lines.map((l) => (l.key === action.key ? { ...l, qty: sent } : l)),
        };
      }
      return { ...cart, lines: cart.lines.filter((l) => l.key !== action.key) };
    }
    case 'clear':
      if (hasSent(cart)) return cart;
      return emptied(cart);
    case 'reset':
      return emptied(cart);
    case 'sent': {
      const sent = { ...cart.sent };
      for (const item of action.items) sent[item.key] = (sent[item.key] ?? 0) + item.qty;
      return { ...cart, orderId: action.orderId, sent };
    }
    case 'unsend': {
      const sent = { ...cart.sent };
      sent[action.key] = Math.max(0, (sent[action.key] ?? 0) - action.qty);
      return {
        ...cart,
        sent,
        lines: cart.lines
          .map((l) => (l.key === action.key ? { ...l, qty: l.qty - action.qty } : l))
          .filter((l) => l.qty > 0),
      };
    }
    case 'restore':
      return action.cart;
    case 'orderType':
      return { ...cart, orderType: action.value };
    case 'channel': {
      const plain = without(without(cart, 'channel'), 'channelOrderId');
      if (!action.channel) return { ...plain, lines: action.lines };
      // Their customer isn't ours: the platform doesn't share the number.
      return {
        ...without(plain, 'customerName'),
        lines: action.lines,
        orderType: 'delivery',
        customerPhone: '',
        channel: action.channel,
      };
    }
    case 'channelOrderId':
      return { ...cart, channelOrderId: action.value.replace(/[^\w-]/g, '').slice(0, 40) };
    case 'customerPhone': {
      const phone = action.value.replace(/\D/g, '').slice(-10);
      // A name belongs to its number: a different number starts without one.
      if (phone === cart.customerPhone) return cart;
      const next: Cart = { ...cart, customerPhone: phone };
      delete next.customerName;
      return next;
    }
    case 'customerName':
      return { ...cart, customerName: action.value.slice(0, 80) };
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

/** The next bill: the same kind of order, except that a platform order doesn't set the pattern. */
function emptied(cart: Cart): Cart {
  return { ...EMPTY_CART, orderType: cart.channel ? 'takeaway' : cart.orderType };
}

function sentQty(cart: Cart, key: string): number {
  return cart.sent?.[key] ?? 0;
}

/** True once any of this bill is on a kitchen ticket. */
export function hasSent(cart: Cart): boolean {
  return Object.values(cart.sent ?? {}).some((qty) => qty > 0);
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
    billTax(cart, tax),
    cart.billDiscount?.discount,
  );
}

export function itemCount(cart: Cart): number {
  return cart.lines.reduce((sum, l) => sum + l.qty, 0);
}
