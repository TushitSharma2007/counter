// A paid bill as it leaves the counter: numbered on the device, queued, then synced
// (CLAUDE.md §7). Pure: ids, time and the bill counter are passed in.
import { discountAmount, type BillTotals, type Discount, type TaxSettings } from './bill.ts';
import { billTax, type Channel } from './channel.ts';
import { cartReducer, EMPTY_CART, type Approver, type Cart } from './cart.ts';

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

// Web Crypto is global in browsers, Deno and Node; this package has no DOM types, so type just what we use.
const webCrypto = (
  globalThis as unknown as { crypto: { getRandomValues(a: Uint8Array): Uint8Array } }
).crypto;

/** UUIDv7: time-ordered, made on the device so offline bills keep stable ids. */
export function uuidv7(
  nowMs = Date.now(),
  random: Uint8Array = webCrypto.getRandomValues(new Uint8Array(10)),
): string {
  const hex = nowMs.toString(16).padStart(12, '0').slice(-12);
  const r = [...random].map((b) => b.toString(16).padStart(2, '0')).join('');
  const variant = ((parseInt(r.slice(4, 6), 16) & 0x3f) | 0x80).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-7${r.slice(1, 4)}-${variant}${r.slice(6, 8)}-${r.slice(8, 20)}`;
}

function ist(iso: string): Date {
  return new Date(Date.parse(iso) + IST_OFFSET_MS);
}

/** Indian financial year (1 April – 31 March) as four digits: 2026-27 → "2627". */
export function financialYear(iso: string): string {
  const d = ist(iso);
  const year = d.getUTCFullYear() % 100;
  const start = d.getUTCMonth() >= 3 ? year : year - 1;
  const pad = (n: number) => String((n + 100) % 100).padStart(2, '0');
  return `${pad(start)}${pad(start + 1)}`;
}

/** The business day a sale belongs to: before the day-close hour, it's still yesterday. */
export function businessDate(iso: string, dayCloseHour = 4): string {
  const d = new Date(ist(iso).getTime() - dayCloseHour * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

/**
 * The day a bill, KOT or receipt goes on. An open drawer keeps its own day through the next one,
 * so a late night stays on the day it started; a drawer older than that was forgotten, and the
 * bill goes on today instead of piling onto a day long gone (CLAUDE.md §13, 21 Dec 2026).
 */
export function billingDay(
  drawerDay: string | undefined,
  nowIso: string,
  dayCloseHour = 4,
): string | undefined {
  if (drawerDay === undefined) return undefined;
  const today = businessDate(nowIso, dayCloseHour);
  return daysBetween(drawerDay, today) <= 1 ? drawerDay : undefined;
}

/** Whole days from one YYYY-MM-DD to another. */
export function daysBetween(from: string, to: string): number {
  return Math.round(
    (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000,
  );
}

/** ARC-T1/2627/000012: outlet, device, financial year, running number on that device. */
export function formatBillNumber(
  outletCode: string,
  deviceCode: string,
  fy: string,
  seq: number,
): string {
  return `${outletCode}-${deviceCode}/${fy}/${String(seq).padStart(6, '0')}`;
}

export interface OrderLine {
  id: string;
  itemId: string;
  name: string;
  variantName: string | null;
  modifiers: { id: string; name: string; pricePaise: number }[];
  unitPaise: number;
  qty: number;
  taxRateBp: number;
  /** At menu price: unitPaise × qty. */
  lineTotalPaise: number;
  /** This line's own discount (not its share of a bill discount). Missing on older bills. */
  discountPaise?: number;
  note?: string | null;
  /** A loyalty reward given free on this line (₹0). */
  rewardId?: string;
}

/**
 * How a bill was settled. `due`: the customer pays later (needs their phone). `advance`: taken
 * earlier for an advance order, as a receipt. `online`: paid to Zomato or Swiggy, who settle later.
 */
export type PaidBy = 'cash' | 'upi' | 'card' | 'due' | 'advance' | 'online';

/** Modes that put money in hand at the counter today. */
export type TakenBy = 'cash' | 'upi' | 'card';

export interface OrderPayment {
  id: string;
  mode: PaidBy;
  amountPaise: number;
  /** Cash handed over, when it was more than the bill. */
  tenderedPaise: number | null;
}

export interface OrderPayload {
  id: string;
  deviceId: string;
  outletId: string;
  financialYear: string;
  billSeq: number;
  billNumber: string;
  businessDate: string;
  createdAt: string;
  orderType: Cart['orderType'];
  customerPhone: string | null;
  /** Typed at the counter (a due or a delivery needs one). Kept with the number. */
  customerName?: string | null;
  /** A paid bill that was voided to be billed again with changes. */
  replacesOrderId?: string | null;
  /** Sold through Zomato or Swiggy, with their order ID. */
  channel?: Channel | null;
  channelOrderId?: string | null;
  /** Who billed it: a PIN-signed-in member at a counter tablet, or the owner on their phone. */
  billedBy: { membershipId: string | null; name: string };
  tax: TaxSettings;
  totals: Omit<BillTotals, 'taxGroups' | 'lineDiscountsPaise' | 'discountPaise'> & {
    /** Missing on bills made before discounts existed. */
    discountPaise?: number;
  };
  /** Dine-in table. */
  table?: string | null;
  billDiscount?: { discount: Discount; reason: string } | null;
  /** The manager who approved a discount above the cashier's limit. */
  discountApprovedBy?: Approver | null;
  lines: OrderLine[];
  payments: OrderPayment[];
  /** The counter tablet's open cash drawer, when there is one (not on owners' phones). */
  shiftId?: string;
}

/** How part (or all) of a bill was paid. Cash may be more than the part, when change was given. */
export interface PaymentPart {
  mode: OrderPayment['mode'];
  amountPaise: number;
  tenderedPaise?: number;
}

export interface BuildOrderInput {
  cart: Cart;
  totals: BillTotals;
  tax: TaxSettings;
  /** One part for a normal bill, several for a split (e.g. ₹200 cash + ₹156 UPI). Must add up to the total. */
  payments: PaymentPart[];
  device: { id: string; code: string };
  outlet: { id: string; code: string };
  billedBy: OrderPayload['billedBy'];
  shiftId?: string;
  /** The next number in this device's series for this financial year. */
  seq: number;
  now: string;
  dayCloseHour?: number;
  /** The counter's open day (its drawer); the clock and dayCloseHour decide when there is none. */
  businessDay?: string;
  newId?: () => string;
}

/**
 * The bill as it stands, before payment: for printing when the customer asks for the bill.
 * No bill number (that is given at payment, so the series stays gapless) and no payments.
 */
export function draftBill(input: Omit<BuildOrderInput, 'payments' | 'seq'>): OrderPayload {
  // Built through buildOrder with a stand-in payment, so the two can never drift apart.
  const stand = Math.max(1, input.totals.totalPaise);
  const order = buildOrder({
    ...input,
    totals: { ...input.totals, totalPaise: stand },
    payments: [{ mode: input.cart.channel ? 'online' : 'cash', amountPaise: stand }],
    seq: 1,
  });
  return {
    ...order,
    billSeq: 0,
    billNumber: '',
    totals: { ...order.totals, totalPaise: input.totals.totalPaise },
    payments: [],
  };
}

export function buildOrder(input: BuildOrderInput): OrderPayload {
  const paid = input.payments.reduce((sum, p) => sum + p.amountPaise, 0);
  // No payment only when there is nothing to pay (a free loyalty reward on its own).
  if (
    (input.payments.length === 0 && input.totals.totalPaise !== 0) ||
    paid !== input.totals.totalPaise ||
    input.payments.some((p) => p.amountPaise <= 0)
  ) {
    throw new RangeError(`Payments (${paid}) must add up to the bill (${input.totals.totalPaise})`);
  }
  const phone = input.cart.customerPhone.length === 10 ? input.cart.customerPhone : null;
  if (!phone && input.payments.some((p) => p.mode === 'due')) {
    throw new RangeError('A bill on due needs the customer’s phone');
  }
  if (input.payments.some((p) => (p.mode === 'online') !== Boolean(input.cart.channel))) {
    throw new RangeError('A Zomato or Swiggy order is paid online, and nothing else is');
  }
  const channelOrderId = input.cart.channelOrderId?.trim();
  const name = input.cart.customerName?.trim().slice(0, 80);
  const newId = input.newId ?? (() => uuidv7());
  const fy = financialYear(input.now);
  return {
    // A running order keeps its id as the bill: its KOTs and the bill stay linked.
    id: input.cart.orderId ?? newId(),
    deviceId: input.device.id,
    outletId: input.outlet.id,
    financialYear: fy,
    billSeq: input.seq,
    billNumber: formatBillNumber(input.outlet.code, input.device.code, fy, input.seq),
    businessDate: input.businessDay ?? businessDate(input.now, input.dayCloseHour),
    createdAt: input.now,
    orderType: input.cart.orderType,
    customerPhone: phone,
    ...(phone && name ? { customerName: name } : {}),
    ...(input.cart.replacesOrderId ? { replacesOrderId: input.cart.replacesOrderId } : {}),
    ...(input.cart.channel
      ? { channel: input.cart.channel, ...(channelOrderId ? { channelOrderId } : {}) }
      : {}),
    billedBy: input.billedBy,
    tax: billTax(input.cart, input.tax),
    totals: {
      itemTotalPaise: input.totals.itemTotalPaise,
      discountPaise: input.totals.discountPaise,
      taxablePaise: input.totals.taxablePaise,
      cgstPaise: input.totals.cgstPaise,
      sgstPaise: input.totals.sgstPaise,
      roundOffPaise: input.totals.roundOffPaise,
      totalPaise: input.totals.totalPaise,
    },
    lines: input.cart.lines.map((l) => ({
      id: newId(),
      itemId: l.itemId,
      name: l.name,
      variantName: l.variant?.name ?? null,
      modifiers: l.modifiers.map((m) => ({ id: m.id, name: m.name, pricePaise: m.pricePaise })),
      unitPaise: l.unitPaise,
      qty: l.qty,
      taxRateBp: l.taxRateBp,
      lineTotalPaise: l.unitPaise * l.qty,
      discountPaise: l.discount ? discountAmount(l.discount, l.unitPaise * l.qty) : 0,
      note: l.note?.trim() ? l.note.trim() : null,
      ...(l.reward ? { rewardId: l.reward.id } : {}),
    })),
    table:
      input.cart.orderType === 'dine_in' && input.cart.table.trim()
        ? input.cart.table.trim()
        : null,
    billDiscount: input.cart.billDiscount ?? null,
    discountApprovedBy: input.cart.discountApprovedBy ?? null,
    payments: input.payments.map((p) => ({
      id: newId(),
      mode: p.mode,
      amountPaise: p.amountPaise,
      tenderedPaise:
        p.tenderedPaise !== undefined && p.tenderedPaise > p.amountPaise ? p.tenderedPaise : null,
    })),
    ...(input.shiftId ? { shiftId: input.shiftId } : {}),
  };
}

/**
 * A paid bill back on the counter, to be billed again with changes. The old bill is voided (its
 * serial number stays used, as GST needs); the new one says which bill it replaces.
 */
export function cartFromBill(bill: OrderPayload): Cart {
  let cart: Cart = {
    ...EMPTY_CART,
    orderType: bill.orderType,
    customerPhone: bill.customerPhone ?? '',
    ...(bill.customerName ? { customerName: bill.customerName } : {}),
    table: bill.table ?? '',
    replacesOrderId: bill.id,
    ...(bill.channel
      ? {
          channel: bill.channel,
          ...(bill.channelOrderId ? { channelOrderId: bill.channelOrderId } : {}),
        }
      : {}),
    ...(bill.billDiscount ? { billDiscount: bill.billDiscount } : {}),
    ...(bill.discountApprovedBy ? { discountApprovedBy: bill.discountApprovedBy } : {}),
  };
  for (const l of bill.lines) {
    cart = cartReducer(cart, {
      type: 'add',
      qty: l.qty,
      line: {
        itemId: l.itemId,
        name: l.name,
        ...(l.variantName ? { variant: { id: l.variantName, name: l.variantName } } : {}),
        modifiers: l.modifiers,
        unitPaise: l.unitPaise,
        taxRateBp: l.taxRateBp,
        ...(l.note ? { note: l.note } : {}),
        ...(l.discountPaise ? { discount: { kind: 'amount', paise: l.discountPaise } } : {}),
      },
    });
  }
  return cart;
}
