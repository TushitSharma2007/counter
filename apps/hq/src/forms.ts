import type { PaymentMethod, Period, PeriodInput } from '@repo/db/hq';
import { parseRupees, rupeesText } from '@repo/ui';
import type { ZodError } from 'zod';
import { addDays, periodEnd, todayIst } from './lib.ts';

/** A period as typed in the form: amounts in rupees, "paid" as a switch. */
export interface PeriodDraft {
  id?: string;
  startsOn: string;
  endsOn: string;
  amount: string;
  paid: boolean;
  paidOn: string;
  method: PaymentMethod;
  reference: string;
  note: string;
}

export function newPeriod(after?: string | null, months = 1): PeriodDraft {
  const start = after && after >= todayIst() ? addDays(after, 1) : todayIst();
  return {
    startsOn: start,
    endsOn: periodEnd(start, months),
    amount: '',
    paid: false,
    paidOn: todayIst(),
    method: 'upi',
    reference: '',
    note: '',
  };
}

export function periodDraft(p: Period): PeriodDraft {
  return {
    id: p.id,
    startsOn: p.startsOn,
    endsOn: p.endsOn,
    amount: rupeesText(p.amountPaise),
    paid: p.paidOn !== null,
    paidOn: p.paidOn ?? todayIst(),
    method: p.method ?? 'upi',
    reference: p.reference ?? '',
    note: p.note ?? '',
  };
}

/** The draft as the server takes it. A blank amount is a free period (₹0). */
export function periodInput(d: PeriodDraft): PeriodInput {
  return {
    ...(d.id ? { id: d.id } : {}),
    startsOn: d.startsOn,
    endsOn: d.endsOn,
    amountPaise: d.amount.trim() === '' ? 0 : (parseRupees(d.amount) ?? -1),
    paidOn: d.paid ? d.paidOn : null,
    method: d.paid ? d.method : null,
    reference: d.reference,
    note: d.note,
  };
}

export interface OutletDraftValue {
  name: string;
  code: string;
  city: string;
  upiVpa: string;
}

export const blankOutlet = (): OutletDraftValue => ({ name: '', code: '', city: '', upiVpa: '' });

/** Zod issues by field path ("outlets.0.code"), for showing next to each field. */
export function fieldErrors(error: ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    out[key] ??= issue.message;
  }
  return out;
}
