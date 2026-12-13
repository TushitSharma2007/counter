// The log book (CLAUDE.md §5 item 5): every counter tablet's day at an outlet, one page per day,
// with the cash in and out behind it. Read-only; tablets write it through record_shift.
import type { CashMovement, CashPurpose, NoteCount } from '@repo/pos-core';
import { z } from 'zod';
import type { Db } from './client.ts';

export interface LogBookShift {
  id: string;
  deviceCode: string;
  deviceLabel: string;
  businessDate: string;
  openedAt: string;
  openedByName: string;
  openingCashPaise: number;
  /** Not closed yet when undefined. */
  closed?: {
    at: string;
    byName: string;
    countedCashPaise: number;
    differencePaise: number;
    /** Counted note by note, when the counter did. */
    count: NoteCount | null;
    /** UPI and card as received (the UPI app, the card machine's settlement); null when not checked. */
    countedUpiPaise: number | null;
    countedCardPaise: number | null;
  };
  openingCount: NoteCount | null;
  note: string | null;
  bills: number;
  salesPaise: number;
  voids: number;
  voidPaise: number;
  cashSalesPaise: number;
  upiSalesPaise: number;
  cardSalesPaise: number;
  cashInPaise: number;
  cashOutPaise: number;
  expectedCashPaise: number;
  /** Billed on due, and paid from advances taken earlier. */
  dueSalesPaise: number;
  onlineSalesPaise: number;
  advanceUsedPaise: number;
  duesReceivedPaise: number;
  advancesReceivedPaise: number;
  refundsPaise: number;
  /** Dues and advances taken in cash, less advances given back in cash. */
  receiptsCashPaise: number;
  /** What UPI and card should add up to: sales plus dues and advances taken that way. */
  expectedUpiPaise: number;
  expectedCardPaise: number;
  topUpPaise: number;
  withdrawalPaise: number;
  drawerExpensePaise: number;
}

export interface LogBookDay {
  businessDate: string;
  shifts: LogBookShift[];
  salesPaise: number;
  /** Short (negative) or over (positive) across the day's closed drawers. */
  differencePaise: number;
  open: number;
}

const DAYS = 60;

/** A stored note count, kept only if it looks like one (the database checks it on the way in). */
function noteCount(v: unknown): NoteCount | null {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return null;
  const out: Record<string, number> = {};
  for (const [k, n] of Object.entries(v)) if (typeof n === 'number') out[k] = n;
  return out;
}

const PURPOSES: readonly string[] = ['other', 'top_up', 'withdrawal', 'expense'];

/** The most recent days with a drawer at this outlet, newest first. */
export async function fetchLogBook(db: Db, outletId: string): Promise<LogBookDay[]> {
  const { data, error } = await db
    .from('shift_summaries')
    .select('*')
    .eq('outlet_id', outletId)
    .order('business_date', { ascending: false })
    .order('opened_at', { ascending: true })
    .limit(DAYS * 4);
  if (error) throw error;

  const days = new Map<string, LogBookDay>();
  for (const r of data) {
    const shift: LogBookShift = {
      id: r.id,
      deviceCode: r.device_code,
      deviceLabel: r.device_label,
      businessDate: r.business_date,
      openedAt: r.opened_at,
      openedByName: r.opened_by_name,
      openingCashPaise: r.opening_cash_paise,
      ...(r.closed_at && r.counted_cash_paise !== null
        ? {
            closed: {
              at: r.closed_at,
              byName: r.closed_by_name ?? '',
              countedCashPaise: r.counted_cash_paise,
              differencePaise: r.difference_paise ?? 0,
              count: noteCount(r.closing_count),
              countedUpiPaise: r.counted_upi_paise,
              countedCardPaise: r.counted_card_paise,
            },
          }
        : {}),
      openingCount: noteCount(r.opening_count),
      note: r.note,
      bills: r.bills ?? 0,
      salesPaise: r.sales_paise ?? 0,
      voids: r.voids ?? 0,
      voidPaise: r.void_paise ?? 0,
      cashSalesPaise: r.cash_sales_paise ?? 0,
      upiSalesPaise: r.upi_sales_paise ?? 0,
      cardSalesPaise: r.card_sales_paise ?? 0,
      cashInPaise: r.cash_in_paise ?? 0,
      cashOutPaise: r.cash_out_paise ?? 0,
      expectedCashPaise: r.expected_cash_paise ?? 0,
      dueSalesPaise: r.due_sales_paise ?? 0,
      onlineSalesPaise: r.online_sales_paise ?? 0,
      advanceUsedPaise: r.advance_used_paise ?? 0,
      duesReceivedPaise: r.dues_received_paise ?? 0,
      advancesReceivedPaise: r.advances_received_paise ?? 0,
      refundsPaise: r.refunds_paise ?? 0,
      receiptsCashPaise: r.receipts_cash_paise ?? 0,
      expectedUpiPaise: r.expected_upi_paise ?? 0,
      expectedCardPaise: r.expected_card_paise ?? 0,
      topUpPaise: r.top_up_paise ?? 0,
      withdrawalPaise: r.withdrawal_paise ?? 0,
      drawerExpensePaise: r.drawer_expense_paise ?? 0,
    };
    const day = days.get(shift.businessDate) ?? {
      businessDate: shift.businessDate,
      shifts: [],
      salesPaise: 0,
      differencePaise: 0,
      open: 0,
    };
    day.shifts.push(shift);
    day.salesPaise += shift.salesPaise;
    if (shift.closed) day.differencePaise += shift.closed.differencePaise;
    else day.open += 1;
    days.set(shift.businessDate, day);
  }
  return [...days.values()].slice(0, DAYS);
}

/** Cash in and out for these drawers, oldest first. */
export async function fetchCashMovements(db: Db, shiftIds: string[]): Promise<CashMovement[]> {
  if (shiftIds.length === 0) return [];
  const { data, error } = await db
    .from('cash_movements')
    .select(
      'id, shift_id, kind, purpose, category, amount_paise, reason, by_membership, by_name, created_at',
    )
    .in('shift_id', shiftIds)
    .order('created_at', { ascending: true })
    .limit(500);
  if (error) throw error;
  return data.map((m) => ({
    id: m.id,
    shiftId: m.shift_id,
    kind: m.kind === 'in' ? 'in' : 'out',
    ...(PURPOSES.includes(m.purpose) && m.purpose !== 'other'
      ? { purpose: m.purpose as CashPurpose }
      : {}),
    ...(m.category ? { category: m.category } : {}),
    amountPaise: m.amount_paise,
    reason: m.reason,
    by: m.by_membership,
    byName: m.by_name,
    at: m.created_at,
  }));
}

const DayTimings = z.array(
  z.object({
    day: z.iso.date(),
    shouldOpenAt: z.string().nullable(),
    openedAt: z.string(),
    openedBy: z.string(),
    /** 0 when on time or early; null when the outlet has no opening time. */
    lateMinutes: z.number().int().nullable(),
    shouldCloseAt: z.string().nullable(),
    /** Null while a drawer is still open. */
    closedAt: z.string().nullable(),
    closedBy: z.string().nullable(),
    /** Negative closed early, positive late; null when not closed or no closing time. */
    closeMinutes: z.number().int().nullable(),
  }),
);
export type DayTimings = z.infer<typeof DayTimings>[number];

/** When each day opened and closed against the outlet's set times, by business day. */
export async function fetchOutletTimings(
  db: Db,
  outletId: string,
  from: string,
  to: string,
): Promise<Map<string, DayTimings>> {
  const { data, error } = await db.rpc('outlet_timings', {
    p_outlet: outletId,
    p_from: from,
    p_to: to,
  });
  if (error) throw error;
  return new Map(DayTimings.parse(data).map((d) => [d.day, d]));
}
