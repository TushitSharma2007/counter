// Dues: what customers still owe, across the business (docs/PARITY_PLAN.md §4). Bills put money on
// due; receipts (made on the device, through the outbox) pay it back.
import { z } from 'zod';
import type { Db } from './client.ts';

const Entry = z.object({
  kind: z.enum(['bill', 'paid']),
  at: z.string(),
  billNumber: z.string().nullable(),
  amountPaise: z.number(),
  mode: z.string(),
});

const CustomerDueSchema = z.object({
  phone: z.string(),
  name: z.string().nullable(),
  givenPaise: z.number(),
  paidBackPaise: z.number(),
  balancePaise: z.number(),
  entries: z.array(Entry),
});
export type CustomerDue = z.infer<typeof CustomerDueSchema>;

/** One number's balance, for the counter. Null when the number isn't a valid phone. */
export async function fetchCustomerDue(
  db: Db,
  orgId: string,
  phone: string,
): Promise<CustomerDue | null> {
  const { data, error } = await db.rpc('customer_due', { p_org: orgId, p_phone: phone });
  if (error) throw error;
  return CustomerDueSchema.nullable().parse(data);
}

const DueRow = z.object({
  phone: z.string(),
  name: z.string().nullable(),
  givenPaise: z.number(),
  paidBackPaise: z.number(),
  balancePaise: z.number(),
  lastBill: z.string().nullable(),
  lastPaid: z.string().nullable(),
});
const DueListSchema = z.object({
  total: z.number(),
  outstandingPaise: z.number(),
  customers: z.array(DueRow),
});
export type DueList = z.infer<typeof DueListSchema>;
export type DueRow = z.infer<typeof DueRow>;

/** Everyone who owes, most first. Owners and managers only. */
export async function fetchDueList(
  db: Db,
  orgId: string,
  opts: { search?: string; limit?: number; offset?: number } = {},
): Promise<DueList> {
  const { data, error } = await db.rpc('due_list', {
    p_org: orgId,
    ...(opts.search ? { p_search: opts.search } : {}),
    p_limit: opts.limit ?? 100,
    p_offset: opts.offset ?? 0,
  });
  if (error) throw error;
  return DueListSchema.parse(data);
}
