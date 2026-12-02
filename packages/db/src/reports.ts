// Reports (CLAUDE.md §5 item 9): a date range added up by the database, for the back office.
import type { Db } from './client.ts';

export interface SalesReport {
  from: string;
  to: string;
  summary: {
    bills: number;
    salesPaise: number;
    itemTotalPaise: number;
    discountPaise: number;
    taxablePaise: number;
    cgstPaise: number;
    sgstPaise: number;
    roundOffPaise: number;
    voids: number;
    voidPaise: number;
    discountedBills: number;
  };
  payments: { cash: number; upi: number; card: number };
  days: {
    day: string;
    bills: number;
    salesPaise: number;
    discountPaise: number;
    taxPaise: number;
    cashPaise: number;
    upiPaise: number;
    cardPaise: number;
  }[];
  items: {
    name: string;
    category: string;
    qty: number;
    grossPaise: number;
    discountPaise: number;
    netPaise: number;
  }[];
  categories: { name: string; qty: number; grossPaise: number; netPaise: number }[];
  staff: {
    name: string;
    bills: number;
    salesPaise: number;
    discountPaise: number;
    voids: number;
  }[];
  hours: { hour: number; bills: number; salesPaise: number }[];
  outlets: {
    name: string;
    code: string;
    bills: number;
    salesPaise: number;
    discountPaise: number;
    taxPaise: number;
  }[];
  gst: { rateBp: number; taxablePaise: number; cgstPaise: number; sgstPaise: number }[];
  discounts: {
    billNumber: string;
    day: string;
    at: string;
    billedBy: string;
    itemTotalPaise: number;
    discountPaise: number;
    reason: string | null;
    approvedBy: string | null;
  }[];
  voids: {
    billNumber: string;
    day: string;
    at: string;
    billedBy: string;
    totalPaise: number;
    reason: string | null;
    approvedBy: string | null;
  }[];
}

export async function fetchSalesReport(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<SalesReport> {
  const { data, error } = await db.rpc('sales_report', {
    p_org: orgId,
    p_from: from,
    p_to: to,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return data as unknown as SalesReport;
}
