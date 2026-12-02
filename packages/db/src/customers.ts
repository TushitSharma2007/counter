// Customers (CLAUDE.md §5 item 10): visits and spend from the phone numbers on bills, a name and
// note per number, and a one-number lookup for the counter.
import type { Db } from './client.ts';

export type Segment = 'new' | 'regular' | 'lapsed' | 'occasional';

export interface Customer {
  phone: string;
  name: string | null;
  note: string | null;
  visits: number;
  spendPaise: number;
  firstVisit: string;
  lastVisit: string;
  segment: Segment;
}

export interface CustomerList {
  total: number;
  segments: Partial<Record<Segment, number>> | null;
  customers: Customer[];
}

export async function listCustomers(
  db: Db,
  {
    orgId,
    search,
    segment,
    limit = 100,
    offset = 0,
  }: { orgId: string; search?: string; segment?: Segment; limit?: number; offset?: number },
): Promise<CustomerList> {
  const { data, error } = await db.rpc('customer_list', {
    p_org: orgId,
    ...(search ? { p_search: search } : {}),
    ...(segment ? { p_segment: segment } : {}),
    p_limit: limit,
    p_offset: offset,
  });
  if (error) throw error;
  return data as unknown as CustomerList;
}

/** Keeps a name and a note for a number (owners and managers). */
export async function saveCustomer(
  db: Db,
  c: { orgId: string; phone: string; name: string; note: string },
): Promise<void> {
  const { error } = await db.from('customers').upsert(
    {
      org_id: c.orgId,
      phone: c.phone,
      name: c.name.trim() === '' ? null : c.name.trim(),
      note: c.note.trim() === '' ? null : c.note.trim(),
    },
    { onConflict: 'org_id,phone' },
  );
  if (error) throw error;
}

export interface CustomerGlance {
  name: string | null;
  visits: number;
  lastVisit: string | null;
}

/** At the counter: who this number is, if they've been before. Null when offline or unknown. */
export async function lookupCustomer(
  db: Db,
  orgId: string,
  phone: string,
): Promise<CustomerGlance | null> {
  const { data, error } = await db.rpc('customer_lookup', { p_org: orgId, p_phone: phone });
  if (error) return null;
  return (data as unknown as CustomerGlance | null) ?? null;
}

export interface CustomerBill {
  id: string;
  billNumber: string;
  businessDate: string;
  totalPaise: number;
  outletName: string;
  items: string;
}

export async function customerBills(db: Db, orgId: string, phone: string): Promise<CustomerBill[]> {
  const { data, error } = await db
    .from('orders')
    .select('id, bill_number, business_date, total_paise, outlets (name), order_items (name, qty)')
    .eq('org_id', orgId)
    .eq('customer_phone', phone)
    .eq('status', 'paid')
    .order('created_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  return data.map((o) => ({
    id: o.id,
    billNumber: o.bill_number,
    businessDate: o.business_date,
    totalPaise: o.total_paise,
    outletName: o.outlets.name,
    items: o.order_items.map((i) => `${String(i.qty)} × ${i.name}`).join(', '),
  }));
}
