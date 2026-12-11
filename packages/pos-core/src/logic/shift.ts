// A counter tablet's cash drawer for a day (CLAUDE.md §5 item 5). Opened by counting the cash,
// cash in/out with a reason, closed by counting again. What's expected in the drawer:
// opening cash + cash taken on paid bills (not change) + cash in - cash out.
import { businessDate, uuidv7, type OrderPayload } from './order.ts';
import { countPaise, tidyCount, type NoteCount } from './count.ts';
import type { Receipt } from './receipt.ts';

export interface ShiftOpen {
  id: string;
  deviceId: string;
  businessDate: string;
  openedAt: string;
  openedBy: string | null;
  openedByName: string;
  openingCashPaise: number;
  /** Counted note by note, when it was. */
  openingCount?: NoteCount;
}

/**
 * What a cash movement was for. A top-up brings change in; a withdrawal is the owner taking cash;
 * an expense is paid from the drawer (and is also kept in Expenses).
 */
export type CashPurpose = 'other' | 'top_up' | 'withdrawal' | 'expense';

export interface CashMovement {
  id: string;
  shiftId: string;
  kind: 'in' | 'out';
  amountPaise: number;
  reason: string;
  by: string | null;
  byName: string;
  at: string;
  /** Missing on movements made before day close v2: 'other'. */
  purpose?: CashPurpose;
  /** An expense's category, e.g. "Milk". */
  category?: string;
}

export interface ShiftClose {
  shiftId: string;
  closedAt: string;
  closedBy: string | null;
  closedByName: string;
  countedCashPaise: number;
  expectedCashPaise: number;
  note: string | null;
  closingCount?: NoteCount;
  /** What reached the UPI app / bank, and the card machine's total; null when not checked. */
  countedUpiPaise?: number | null;
  countedCardPaise?: number | null;
}

/** What the outbox sends to `record_shift`, in the order it happened. */
export type ShiftEvent =
  | { kind: 'open'; shift: ShiftOpen }
  | { kind: 'cash'; movement: CashMovement }
  | { kind: 'close'; close: ShiftClose };

interface Who {
  membershipId: string | null;
  name: string;
}

const MAX_PAISE = 100_000_000; // ₹10 lakh: more than any kiosk drawer, catches a slipped finger

function checkAmount(paise: number, allowZero: boolean): void {
  if (!Number.isInteger(paise) || paise < (allowZero ? 0 : 1) || paise > MAX_PAISE) {
    throw new RangeError(`Cash amount ${paise} is out of range`);
  }
}

export function openShift(input: {
  deviceId: string;
  openingCashPaise: number;
  /** When counted note by note: must add up to the opening cash. */
  openingCount?: NoteCount;
  by: Who;
  now: string;
  dayCloseHour?: number;
  newId?: () => string;
}): ShiftOpen {
  checkAmount(input.openingCashPaise, true);
  if (input.openingCount && countPaise(input.openingCount) !== input.openingCashPaise) {
    throw new RangeError('The note count doesn’t add up to the opening cash');
  }
  return {
    id: (input.newId ?? uuidv7)(),
    deviceId: input.deviceId,
    businessDate: businessDate(input.now, input.dayCloseHour),
    openedAt: input.now,
    openedBy: input.by.membershipId,
    openedByName: input.by.name,
    openingCashPaise: input.openingCashPaise,
    ...(input.openingCount ? { openingCount: tidyCount(input.openingCount) } : {}),
  };
}

export function cashMovement(input: {
  shiftId: string;
  kind: CashMovement['kind'];
  amountPaise: number;
  reason: string;
  purpose?: CashPurpose;
  category?: string;
  by: Who;
  now: string;
  newId?: () => string;
}): CashMovement {
  checkAmount(input.amountPaise, false);
  const reason = input.reason.trim();
  if (reason.length === 0 || reason.length > 200) throw new RangeError('A reason is needed');
  const purpose = input.purpose ?? 'other';
  if (
    (purpose === 'top_up' && input.kind !== 'in') ||
    ((purpose === 'withdrawal' || purpose === 'expense') && input.kind !== 'out')
  ) {
    throw new RangeError(`A ${purpose} can't be cash ${input.kind}`);
  }
  const category = input.category?.trim() ?? '';
  if (purpose === 'expense' && (category.length === 0 || category.length > 40)) {
    throw new RangeError('An expense needs its category');
  }
  return {
    id: (input.newId ?? uuidv7)(),
    shiftId: input.shiftId,
    kind: input.kind,
    amountPaise: input.amountPaise,
    reason,
    by: input.by.membershipId,
    byName: input.by.name,
    at: input.now,
    ...(purpose === 'other' ? {} : { purpose }),
    ...(purpose === 'expense' ? { category } : {}),
  };
}

/** The bills a summary needs: their payments, and whether they were voided. */
export interface ShiftBill {
  payments: OrderPayload['payments'];
  totalPaise: number;
  voided: boolean;
}

export interface ShiftSummary {
  bills: number;
  salesPaise: number;
  voids: number;
  voidPaise: number;
  cashSalesPaise: number;
  upiSalesPaise: number;
  cardSalesPaise: number;
  /** Billed but still owed by customers. */
  dueSalesPaise: number;
  /** Zomato and Swiggy orders: the platform settles them later, so no drawer expects them. */
  onlineSalesPaise: number;
  /** Paid out of advances taken earlier. */
  advanceUsedPaise: number;
  duesReceivedPaise: number;
  advancesReceivedPaise: number;
  refundsPaise: number;
  /** Receipts in cash (dues and advances) less cash refunds: part of the drawer. */
  receiptsCashPaise: number;
  /** Dues and advances taken by UPI / card (less refunds): they reach the bank, not the drawer. */
  receiptsUpiPaise: number;
  receiptsCardPaise: number;
  /** What should have reached the bank by UPI, and by card: sales plus receipts. */
  expectedUpiPaise: number;
  expectedCardPaise: number;
  topUpPaise: number;
  withdrawalPaise: number;
  drawerExpensePaise: number;
  cashInPaise: number;
  cashOutPaise: number;
  expectedCashPaise: number;
}

export function summariseShift(
  shift: Pick<ShiftOpen, 'openingCashPaise'>,
  movements: readonly Pick<CashMovement, 'kind' | 'amountPaise' | 'purpose'>[],
  bills: readonly ShiftBill[],
  receipts: readonly Pick<Receipt, 'kind' | 'mode' | 'amountPaise'>[] = [],
): ShiftSummary {
  const s: ShiftSummary = {
    bills: 0,
    salesPaise: 0,
    voids: 0,
    voidPaise: 0,
    cashSalesPaise: 0,
    upiSalesPaise: 0,
    cardSalesPaise: 0,
    dueSalesPaise: 0,
    onlineSalesPaise: 0,
    advanceUsedPaise: 0,
    duesReceivedPaise: 0,
    advancesReceivedPaise: 0,
    refundsPaise: 0,
    receiptsCashPaise: 0,
    receiptsUpiPaise: 0,
    receiptsCardPaise: 0,
    expectedUpiPaise: 0,
    expectedCardPaise: 0,
    topUpPaise: 0,
    withdrawalPaise: 0,
    drawerExpensePaise: 0,
    cashInPaise: 0,
    cashOutPaise: 0,
    expectedCashPaise: 0,
  };
  for (const bill of bills) {
    if (bill.voided) {
      s.voids += 1;
      s.voidPaise += bill.totalPaise;
      continue;
    }
    s.bills += 1;
    s.salesPaise += bill.totalPaise;
    for (const p of bill.payments) {
      // amountPaise is what the bill took; any extra cash tendered went back as change.
      if (p.mode === 'cash') s.cashSalesPaise += p.amountPaise;
      else if (p.mode === 'upi') s.upiSalesPaise += p.amountPaise;
      else if (p.mode === 'card') s.cardSalesPaise += p.amountPaise;
      else if (p.mode === 'due') s.dueSalesPaise += p.amountPaise;
      else if (p.mode === 'online') s.onlineSalesPaise += p.amountPaise;
      else s.advanceUsedPaise += p.amountPaise;
    }
  }
  for (const m of movements) {
    if (m.kind === 'in') s.cashInPaise += m.amountPaise;
    else s.cashOutPaise += m.amountPaise;
    if (m.purpose === 'top_up') s.topUpPaise += m.amountPaise;
    else if (m.purpose === 'withdrawal') s.withdrawalPaise += m.amountPaise;
    else if (m.purpose === 'expense') s.drawerExpensePaise += m.amountPaise;
  }
  for (const r of receipts) {
    if (r.kind === 'due') s.duesReceivedPaise += r.amountPaise;
    else if (r.kind === 'advance') s.advancesReceivedPaise += r.amountPaise;
    else s.refundsPaise += r.amountPaise;
    const signed = r.kind === 'refund' ? -r.amountPaise : r.amountPaise;
    if (r.mode === 'cash') s.receiptsCashPaise += signed;
    else if (r.mode === 'upi') s.receiptsUpiPaise += signed;
    else s.receiptsCardPaise += signed;
  }
  s.expectedUpiPaise = s.upiSalesPaise + s.receiptsUpiPaise;
  s.expectedCardPaise = s.cardSalesPaise + s.receiptsCardPaise;
  s.expectedCashPaise =
    shift.openingCashPaise +
    s.cashSalesPaise +
    s.receiptsCashPaise +
    s.cashInPaise -
    s.cashOutPaise;
  return s;
}

export function closeShift(input: {
  shiftId: string;
  countedCashPaise: number;
  expectedCashPaise: number;
  note?: string;
  closingCount?: NoteCount;
  countedUpiPaise?: number | null;
  countedCardPaise?: number | null;
  by: Who;
  now: string;
}): ShiftClose {
  checkAmount(input.countedCashPaise, true);
  if (input.closingCount && countPaise(input.closingCount) !== input.countedCashPaise) {
    throw new RangeError('The note count doesn’t add up to the cash counted');
  }
  for (const v of [input.countedUpiPaise, input.countedCardPaise]) {
    if (v !== undefined && v !== null) checkAmount(v, true);
  }
  const note = input.note?.trim() ?? '';
  if (note.length > 500) throw new RangeError('The note is too long');
  return {
    shiftId: input.shiftId,
    closedAt: input.now,
    closedBy: input.by.membershipId,
    closedByName: input.by.name,
    countedCashPaise: input.countedCashPaise,
    expectedCashPaise: input.expectedCashPaise,
    note: note === '' ? null : note,
    ...(input.closingCount ? { closingCount: tidyCount(input.closingCount) } : {}),
    countedUpiPaise: input.countedUpiPaise ?? null,
    countedCardPaise: input.countedCardPaise ?? null,
  };
}

/** Counted minus expected: negative is short, positive is over. */
export function cashDifference(countedPaise: number, expectedPaise: number): number {
  return countedPaise - expectedPaise;
}
