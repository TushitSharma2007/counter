// Every report in one list, grouped as on the Reports page. `key` reports open on /reports?r=;
// `to` ones live on their own page and are listed here so the owner finds them in one place.
import type { LinkProps } from '@tanstack/react-router';

export const REPORT_KEYS = [
  'summary',
  'days',
  'hours',
  'types',
  'outlets',
  'counters',
  'staff',
  'items',
  'sizes',
  'categories',
  'gst',
  'discounts',
  'voids',
  'kots',
  'rewards',
] as const;
export type ReportKey = (typeof REPORT_KEYS)[number];

export interface ReportEntry {
  id: string;
  title: string;
  about: string;
  key?: ReportKey;
  to?: NonNullable<LinkProps['to']>;
}

export interface ReportGroup {
  title: string;
  reports: ReportEntry[];
}

const r = (key: ReportKey, title: string, about: string): ReportEntry => ({
  id: key,
  key,
  title,
  about,
});

export const REPORT_GROUPS: ReportGroup[] = [
  {
    title: 'Sales',
    reports: [
      r('summary', 'Summary', 'Everything on one page: sales, payments, GST, expenses and profit'),
      r('days', 'Sales by day', 'Each day’s bills, payment modes, discounts and GST'),
      r('hours', 'Sales by hour', 'Your busy and quiet hours'),
      r('types', 'Order types', 'Takeaway, dine-in, delivery, Zomato and Swiggy'),
      r('outlets', 'Outlet comparison', 'Sales, bills, discounts and GST for each outlet'),
      r('counters', 'Counters', 'Sales and voids from each tablet, PC or phone'),
      r('staff', 'Staff', 'Bills, sales, discounts and voids by who billed'),
    ],
  },
  {
    title: 'Items',
    reports: [
      r('items', 'Items', 'How many of each item sold, and for how much'),
      r('sizes', 'Sizes', 'Which sizes of each drink sell'),
      r('categories', 'Categories', 'Sales by menu category'),
    ],
  },
  {
    title: 'Tax and checks',
    reports: [
      r('gst', 'GST', 'Taxable value, CGST and SGST by rate, for your return'),
      r('discounts', 'Discounts', 'Every discounted bill, its reason and who approved it'),
      r('voids', 'Voids', 'Cancelled bills, the reason and who approved'),
      r('kots', 'Taken off kitchen tickets', 'Items removed after they went to the kitchen'),
      r('rewards', 'Loyalty rewards', 'Free items given on loyalty cards, at stock cost'),
    ],
  },
  {
    title: 'On their own pages',
    reports: [
      {
        id: 'pnl',
        title: 'Profit and loss',
        about: 'Expenses and profit by month and outlet',
        to: '/expenses',
      },
      {
        id: 'stock',
        title: 'Stock and wastage',
        about: 'Stock, purchases, wastage, food cost',
        to: '/inventory',
      },
      {
        id: 'platforms',
        title: 'Zomato and Swiggy payouts',
        about: 'What they owe and what they paid',
        to: '/platforms',
      },
      {
        id: 'logbook',
        title: 'Cash drawer log book',
        about: 'Each day’s opening, closing, short or over',
        to: '/logbook',
      },
      {
        id: 'bills',
        title: 'Bills',
        about: 'Every bill by day: reprint, share, void',
        to: '/bills',
      },
      {
        id: 'customers',
        title: 'Customers',
        about: 'Regulars, new and lapsed; visits and spend',
        to: '/customers',
      },
      {
        id: 'feedback',
        title: 'Feedback',
        about: 'Ratings from the QR on the bill',
        to: '/ratings',
      },
      {
        id: 'snapshot',
        title: 'Daily snapshot',
        about: 'Yesterday against past weeks and outlets',
        to: '/snapshot',
      },
    ],
  },
];

export const ALL_REPORTS = REPORT_GROUPS.flatMap((g) => g.reports);

export function reportTitle(key: ReportKey): string {
  return ALL_REPORTS.find((x) => x.key === key)?.title ?? 'Report';
}

const FAVOURITES = 'counter.report-favourites';

export function loadFavourites(): string[] {
  try {
    const raw = localStorage.getItem(FAVOURITES);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavourites(ids: string[]): void {
  try {
    localStorage.setItem(FAVOURITES, JSON.stringify(ids));
  } catch {
    // Private mode: favourites last only this visit.
  }
}
