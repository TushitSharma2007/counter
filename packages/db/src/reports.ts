// Reports (CLAUDE.md §5 item 9): a date range added up by the database, for the back office.
import { z } from 'zod';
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
    /** Sold through Zomato and Swiggy, who pay the GST on it. */
    platformSalesPaise: number;
    voids: number;
    voidPaise: number;
    discountedBills: number;
  };
  payments: { cash: number; upi: number; card: number; online: number };
  days: {
    day: string;
    bills: number;
    salesPaise: number;
    discountPaise: number;
    taxPaise: number;
    cashPaise: number;
    upiPaise: number;
    cardPaise: number;
    onlinePaise: number;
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

const Paise = z.number();
const ReportExtrasSchema = z.object({
  payments: z.object({
    cash: Paise,
    upi: Paise,
    card: Paise,
    due: Paise,
    advance: Paise,
    online: Paise,
  }),
  receipts: z.object({ duesPaise: Paise, advancesPaise: Paise, refundsPaise: Paise }),
  expenses: z.object({
    totalPaise: Paise,
    fromDrawerPaise: Paise,
    categories: z.array(z.object({ category: z.string(), amountPaise: Paise })),
  }),
  drawers: z.object({
    closed: z.number(),
    open: z.number(),
    openingPaise: Paise,
    expectedPaise: Paise,
    countedPaise: Paise,
  }),
  orderTypes: z.array(
    z.object({
      type: z.enum(['counter', 'takeaway', 'dine_in', 'delivery']),
      channel: z.enum(['zomato', 'swiggy']).nullable(),
      bills: z.number(),
      salesPaise: Paise,
    }),
  ),
  variants: z.array(
    z.object({ item: z.string(), variant: z.string(), qty: z.number(), netPaise: Paise }),
  ),
  counters: z.array(
    z.object({
      outlet: z.string(),
      code: z.string(),
      label: z.string(),
      personal: z.boolean(),
      bills: z.number(),
      salesPaise: Paise,
      voids: z.number(),
    }),
  ),
  /** Free loyalty rewards given on bills, with the stock they used. */
  rewards: z
    .array(
      z.object({
        at: z.string(),
        outlet: z.string(),
        billNumber: z.string(),
        customer: z.string().nullable(),
        item: z.string(),
        qty: z.number(),
        costPaise: Paise,
      }),
    )
    .default([]),
  kotChanges: z.array(
    z.object({
      at: z.string(),
      outlet: z.string(),
      kot: z.number(),
      deviceCode: z.string(),
      by: z.string().nullable(),
      reason: z.string().nullable(),
      cancelled: z.boolean(),
      billNumber: z.string().nullable(),
      items: z.string().nullable(),
      qty: z.number(),
    }),
  ),
});
export type ReportExtras = z.infer<typeof ReportExtrasSchema>;

/**
 * What sales_report leaves out: payment modes with dues and advances, receipts, expenses, drawers,
 * order types, sizes sold, counters and items taken off kitchen tickets.
 */
export async function fetchReportExtras(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<ReportExtras> {
  const { data, error } = await db.rpc('report_extras', {
    p_org: orgId,
    p_from: from,
    p_to: to,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return ReportExtrasSchema.parse(data);
}
