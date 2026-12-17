import type { SnapshotDay, SnapshotOutlet } from '@repo/db';

/** Change from `base` to `value` as a fraction (0.12 = 12% up); undefined with nothing to compare. */
export function change(value: number, base: number): number | undefined {
  return base > 0 ? (value - base) / base : undefined;
}

const empty = (day: string): SnapshotDay => ({
  day,
  salesPaise: 0,
  bills: 0,
  counterBills: 0,
  withPhone: 0,
});

/** Every outlet added up, day by day (the day first, then 1, 2 and 3 weeks before). */
export function groupDays(outlets: SnapshotOutlet[]): SnapshotDay[] {
  const days = outlets[0]?.days.map((d) => empty(d.day)) ?? [];
  for (const o of outlets)
    o.days.forEach((d, i) => {
      const g = days[i];
      if (!g) return;
      g.salesPaise += d.salesPaise;
      g.bills += d.bills;
      g.counterBills += d.counterBills;
      g.withPhone += d.withPhone;
    });
  return days;
}

export interface GrossSales {
  salesPaise: number;
  /** The average of the same weekday in the three weeks before (weeks with no sales left out). */
  averagePaise: number;
  change: number | undefined;
  /** Oldest first, for the chart: 3 weeks ago, 2 weeks ago, last week, the day. */
  bars: { day: string; salesPaise: number; isDay: boolean }[];
}

export function grossSales(days: SnapshotDay[]): GrossSales {
  const [day, ...before] = days;
  const traded = before.filter((d) => d.salesPaise > 0);
  const averagePaise =
    traded.length > 0
      ? Math.round(traded.reduce((s, d) => s + d.salesPaise, 0) / traded.length)
      : 0;
  const salesPaise = day?.salesPaise ?? 0;
  return {
    salesPaise,
    averagePaise,
    change: change(salesPaise, averagePaise),
    bars: [...days].reverse().map((d) => ({
      day: d.day,
      salesPaise: d.salesPaise,
      isDay: d.day === day?.day,
    })),
  };
}

export interface OutletStanding {
  id: string;
  name: string;
  salesPaise: number;
  /** Against the group average; undefined when the group sold nothing. */
  change: number | undefined;
}

/** Each outlet's sales on the day against the average outlet, best first. */
export function outletStanding(outlets: SnapshotOutlet[]): {
  averagePaise: number;
  rows: OutletStanding[];
} {
  const sales = outlets.map((o) => ({ o, s: o.days[0]?.salesPaise ?? 0 }));
  const averagePaise =
    outlets.length > 0 ? Math.round(sales.reduce((t, x) => t + x.s, 0) / outlets.length) : 0;
  return {
    averagePaise,
    rows: sales
      .map(({ o, s }) => ({
        id: o.id,
        name: o.name,
        salesPaise: s,
        change: change(s, averagePaise),
      }))
      .sort((a, b) => b.salesPaise - a.salesPaise || a.name.localeCompare(b.name)),
  };
}

export interface OrdersAov {
  bills: number;
  lastWeekBills: number;
  billsChange: number | undefined;
  aovPaise: number;
  lastWeekAovPaise: number;
  aovChange: number | undefined;
}

/** Orders and average order value on the day against the same day last week. */
export function ordersAov(days: SnapshotDay[]): OrdersAov {
  const day = days[0] ?? empty('');
  const last = days[1] ?? empty('');
  const aov = (d: SnapshotDay) => (d.bills > 0 ? Math.round(d.salesPaise / d.bills) : 0);
  return {
    bills: day.bills,
    lastWeekBills: last.bills,
    billsChange: change(day.bills, last.bills),
    aovPaise: aov(day),
    lastWeekAovPaise: aov(last),
    aovChange: change(aov(day), aov(last)),
  };
}

/** Share of counter bills with the customer's number; undefined with no counter bills. */
export function captureRate(d: SnapshotDay | undefined): number | undefined {
  return d && d.counterBills > 0 ? d.withPhone / d.counterBills : undefined;
}
