// The live owner dashboard (CLAUDE.md §5 item 6): a business day added up by the database, and
// a Realtime listener that says when to ask again. Totals never stream row by row (§10).
import type { Db } from './client.ts';

export interface SalesSummary {
  day: string;
  salesPaise: number;
  bills: number;
  voids: number;
  voidPaise: number;
  lastWeekSalesPaise: number;
  lastBillAt: string | null;
  /** Hours of the day in India (0–23) that had sales. */
  byHour: { hour: number; salesPaise: number; bills: number }[];
  payments: { cash: number; upi: number; card: number; online: number };
  topItems: { name: string; qty: number; salesPaise: number }[];
  /** Every outlet the reader can see, busiest first, including ones with no sales yet. */
  outlets: {
    id: string;
    name: string;
    code: string;
    salesPaise: number;
    bills: number;
    lastBillAt: string | null;
  }[];
}

export async function fetchSalesSummary(
  db: Db,
  { orgId, day, outletId }: { orgId: string; day: string; outletId?: string },
): Promise<SalesSummary> {
  const { data, error } = await db.rpc('sales_summary', {
    p_org: orgId,
    p_day: day,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return data as unknown as SalesSummary;
}

export interface DashboardRange {
  from: string;
  to: string;
  salesPaise: number;
  bills: number;
  taxPaise: number;
  discountPaise: number;
  voids: number;
  voidPaise: number;
  /** The run of days of the same length just before `from`. */
  prevSalesPaise: number;
  prevBills: number;
  payments: { cash: number; upi: number; card: number; online: number; due: number; advance: number };
  /** Order type, or `zomato` / `swiggy` for their orders. */
  byType: { type: string; bills: number; salesPaise: number }[];
  /** Every day from `from` (or 13 days before `to`, if that is earlier) to `to`. */
  byDay: { day: string; salesPaise: number; bills: number }[];
  topItems: { name: string; qty: number; salesPaise: number }[];
  lowItems: { name: string; qty: number; salesPaise: number }[];
  expensesPaise: number;
  outlets: SalesSummary['outlets'];
}

export async function fetchDashboardRange(
  db: Db,
  { orgId, from, to, outletId }: { orgId: string; from: string; to: string; outletId?: string },
): Promise<DashboardRange> {
  const { data, error } = await db.rpc('dashboard_range', {
    p_org: orgId,
    p_from: from,
    p_to: to,
    ...(outletId ? { p_outlet: outletId } : {}),
  });
  if (error) throw error;
  return data as unknown as DashboardRange;
}

/**
 * Calls `onChange` when a bill at this business is saved or voided (for outlets the reader can
 * see). One channel per open dashboard; returns the function that closes it.
 */
export function watchBills(db: Db, orgId: string, onChange: () => void): () => void {
  const channel = db
    .channel(`bills:${orgId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'orders', filter: `org_id=eq.${orgId}` },
      onChange,
    )
    .subscribe();
  return () => {
    void db.removeChannel(channel);
  };
}

/** One outlet on one day, for the daily snapshot. */
export interface SnapshotDay {
  day: string;
  salesPaise: number;
  bills: number;
  /** Bills made at the counter (not Zomato or Swiggy): what the capture rate is out of. */
  counterBills: number;
  /** Counter bills with the customer's number on them. */
  withPhone: number;
}

export interface SnapshotOutlet {
  id: string;
  name: string;
  code: string;
  /** The day, then the same weekday 1, 2 and 3 weeks before. */
  days: SnapshotDay[];
}

/** A business day next to the same weekday in the three weeks before, per outlet. */
export async function fetchDailySnapshot(
  db: Db,
  { orgId, day }: { orgId: string; day: string },
): Promise<SnapshotOutlet[]> {
  const { data, error } = await db.rpc('daily_snapshot', { p_org: orgId, p_day: day });
  if (error) throw error;
  return data as unknown as SnapshotOutlet[];
}
