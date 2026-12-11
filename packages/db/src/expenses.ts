// Expenses and profit and loss (CLAUDE.md §5 item 8). Rows are written straight to the table;
// row level security decides who may (owners: everything, managers: their outlets).
import { uuidv7 } from '@repo/pos-core';
import { z } from 'zod';
import type { Db } from './client.ts';

export const EXPENSE_CATEGORIES = [
  'Rent',
  'Salaries',
  'Milk & dairy',
  'Coffee & tea',
  'Groceries',
  'Packaging',
  'Electricity',
  'Gas',
  'Water',
  'Internet & phone',
  'Repairs',
  'Cleaning',
  'Marketing',
  'Transport',
  'Other',
] as const;

export const PAID_VIA = ['cash', 'upi', 'bank', 'card', 'cheque'] as const;

const blankToUndefined = (v: string) => (v === '' ? undefined : v);

export const ExpenseInput = z.object({
  id: z.uuid().optional(),
  orgId: z.uuid(),
  /** null: for the whole business. */
  outletId: z.uuid().nullable(),
  spentOn: z.iso.date('Pick a date'),
  category: z.string().trim().min(1, 'Pick a category').max(40),
  amountPaise: z
    .number()
    .int('Enter the amount in rupees')
    .positive('Enter the amount')
    .max(100_000_000_000),
  paidVia: z.enum(PAID_VIA),
  vendor: z.string().trim().max(80).transform(blankToUndefined).optional(),
  note: z.string().trim().max(300).transform(blankToUndefined).optional(),
});
export type ExpenseInput = z.input<typeof ExpenseInput>;

export interface Expense {
  id: string;
  outletId: string | null;
  spentOn: string;
  category: string;
  amountPaise: number;
  paidVia: (typeof PAID_VIA)[number];
  vendor: string | null;
  note: string | null;
  createdByName: string;
  /** Paid from a counter's cash drawer: it is kept with that day's drawer, so it isn't edited here. */
  fromDrawer: boolean;
}

const LIMIT = 1_000;

export async function listExpenses(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<Expense[]> {
  let query = db
    .from('expenses')
    .select(
      'id, outlet_id, spent_on, category, amount_paise, paid_via, vendor, note, shift_id, profiles (full_name)',
    )
    .eq('org_id', orgId)
    .is('deleted_at', null)
    .gte('spent_on', from)
    .lte('spent_on', to)
    .order('spent_on', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(LIMIT);
  if (outletId) query = query.eq('outlet_id', outletId);
  const { data, error } = await query;
  if (error) throw error;
  return data.map((e) => ({
    id: e.id,
    outletId: e.outlet_id,
    spentOn: e.spent_on,
    category: e.category,
    amountPaise: e.amount_paise,
    paidVia: PAID_VIA.includes(e.paid_via as Expense['paidVia'])
      ? (e.paid_via as Expense['paidVia'])
      : 'cash',
    vendor: e.vendor,
    note: e.note,
    createdByName: e.profiles?.full_name ?? 'Counter',
    fromDrawer: e.shift_id !== null,
  }));
}

export async function saveExpense(db: Db, input: ExpenseInput): Promise<string> {
  const e = ExpenseInput.parse(input);
  const row = {
    org_id: e.orgId,
    outlet_id: e.outletId,
    spent_on: e.spentOn,
    category: e.category,
    amount_paise: e.amountPaise,
    paid_via: e.paidVia,
    vendor: e.vendor ?? null,
    note: e.note ?? null,
  };
  if (e.id) {
    const { error } = await db.from('expenses').update(row).eq('id', e.id);
    if (error) throw error;
    return e.id;
  }
  const id = uuidv7();
  const { error } = await db.from('expenses').insert({ id, ...row });
  if (error) throw error;
  return id;
}

/** Removed from the books, but the row stays (with when it was removed). */
export async function removeExpense(db: Db, id: string): Promise<void> {
  const { error } = await db
    .from('expenses')
    .update({ deleted_at: new Date().toISOString() })
    .eq('id', id);
  if (error) throw error;
}

export interface ProfitAndLoss {
  from: string;
  to: string;
  bills: number;
  salesPaise: number;
  gstPaise: number;
  netSalesPaise: number;
  discountPaise: number;
  cogsPaise: number;
  /** Stock thrown away, at cost. */
  wastagePaise?: number;
  grossProfitPaise: number;
  /** What Zomato and Swiggy keep, at the rates the owner set. */
  platformFeesPaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  expenseCategories: { category: string; amountPaise: number }[];
  months: { month: string; netSalesPaise: number; expensesPaise: number }[];
}

export async function fetchProfitAndLoss(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<ProfitAndLoss> {
  const { data, error } = await db.rpc('profit_and_loss', {
    p_org: orgId,
    p_from: from,
    p_to: to,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return data as unknown as ProfitAndLoss;
}
