// The owner's back office, grouped the way a café owner thinks about it. One list feeds the
// sidebar on PC and the menu on Home on a phone, so the two never drift apart.
import type { LinkProps } from '@tanstack/react-router';
import type { LucideIcon } from 'lucide-react';
import {
  Armchair,
  Bike,
  BookOpen,
  BookOpenCheck,
  Boxes,
  Building2,
  ChartNoAxesColumn,
  Contact,
  CookingPot,
  FileSpreadsheet,
  House,
  Landmark,
  MessageSquareText,
  Radio,
  ReceiptText,
  Sparkle,
  Stamp,
  Star,
  Table2,
  Tablet,
  Users,
  UtensilsCrossed,
  Warehouse,
} from 'lucide-react';

/** Settings that open as a sheet on Home (`/home?open=…`). */
export const HOME_SHEETS = ['business', 'summary', 'sheets', 'accounts', 'tables'] as const;
export type HomeSheet = (typeof HOME_SHEETS)[number];

export interface NavItem {
  label: string;
  hint: string;
  icon: LucideIcon;
  to: NonNullable<LinkProps['to']>;
  open?: HomeSheet;
  ownerOnly?: boolean;
  /** Shown only when the business has a central store. */
  store?: boolean;
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

export const OWNER_NAV: NavGroup[] = [
  {
    title: 'Overview',
    items: [
      { label: 'Home', hint: 'Your outlets, bill at one', icon: House, to: '/home' },
      {
        label: 'Dashboard',
        hint: 'Live sales, hour by hour',
        icon: ChartNoAxesColumn,
        to: '/dashboard',
      },
      {
        label: 'Live outlets',
        hint: 'Open or closed, live orders, approvals',
        icon: Radio,
        to: '/live-outlets',
      },
      {
        label: 'Daily snapshot',
        hint: 'Yesterday against past weeks',
        icon: Sparkle,
        to: '/snapshot',
      },
    ],
  },
  {
    title: 'Sales',
    items: [
      { label: 'Bills', hint: 'Reprint, share, void', icon: ReceiptText, to: '/bills' },
      {
        label: 'Reports',
        hint: 'Item, staff, hour, GST; CSV and PDF',
        icon: FileSpreadsheet,
        to: '/reports',
      },
      {
        label: 'Zomato and Swiggy',
        hint: 'Prices, commission, payouts',
        icon: Bike,
        to: '/platforms',
      },
      { label: 'Customers', hint: 'Regulars, new and lapsed', icon: Contact, to: '/customers' },
      { label: 'Feedback', hint: 'Ratings from the bill QR', icon: Star, to: '/ratings' },
      { label: 'Loyalty card', hint: 'Stamps and rewards', icon: Stamp, to: '/loyalty' },
    ],
  },
  {
    title: 'Menu and stock',
    items: [
      { label: 'Menu', hint: 'Items, sizes, add-ons, prices', icon: UtensilsCrossed, to: '/menu' },
      {
        label: 'Recipes',
        hint: 'What each drink uses, food cost',
        icon: CookingPot,
        to: '/recipes',
      },
      { label: 'Inventory', hint: 'Stock, purchases, wastage', icon: Boxes, to: '/inventory' },
      {
        label: 'Central store',
        hint: 'What the store makes and sends',
        icon: Warehouse,
        to: '/central-store',
        store: true,
      },
    ],
  },
  {
    title: 'Money',
    items: [
      { label: 'Log book', hint: 'Each day’s cash drawer', icon: BookOpen, to: '/logbook' },
      {
        label: 'Expenses & profit',
        hint: 'Rent, salaries; P&L',
        icon: Landmark,
        to: '/expenses',
      },
      {
        label: 'Accounts for the CA',
        hint: 'Bank, loans, capital, assets',
        icon: BookOpenCheck,
        to: '/home',
        open: 'accounts',
        ownerOnly: true,
      },
    ],
  },
  {
    title: 'Team and outlets',
    items: [
      { label: 'Staff & devices', hint: 'PINs, counters', icon: Users, to: '/staff' },
      { label: 'Tables', hint: 'For dine-in', icon: Armchair, to: '/home', open: 'tables' },
      {
        label: 'Set up a counter',
        hint: 'On the tablet or PC at the outlet',
        icon: Tablet,
        to: '/device/setup',
      },
    ],
  },
  {
    title: 'Settings',
    items: [
      {
        label: 'Business details',
        hint: 'Name, GSTIN, GST scheme',
        icon: Building2,
        to: '/home',
        open: 'business',
        ownerOnly: true,
      },
      {
        label: 'Daily summary',
        hint: 'Telegram and email',
        icon: MessageSquareText,
        to: '/home',
        open: 'summary',
        ownerOnly: true,
      },
      {
        label: 'Google Sheets',
        hint: 'A sheet per outlet',
        icon: Table2,
        to: '/home',
        open: 'sheets',
        ownerOnly: true,
      },
    ],
  },
];

/** Paths that sit inside the owner's sidebar (never on a shared counter device). */
export const OWNER_PATHS = [
  '/home',
  '/dashboard',
  '/live-outlets',
  '/snapshot',
  '/bills',
  '/reports',
  '/platforms',
  '/customers',
  '/ratings',
  '/loyalty',
  '/menu',
  '/recipes',
  '/inventory',
  '/central-store',
  '/logbook',
  '/expenses',
  '/staff',
];

export function visibleNav(opts: {
  owner: boolean;
  hasStore: boolean;
  locked: boolean;
}): NavGroup[] {
  return OWNER_NAV.map((group) => ({
    title: group.title,
    items: group.items.filter(
      (item) =>
        (!item.ownerOnly || opts.owner) &&
        (!item.store || opts.hasStore) &&
        (!opts.locked || (item.to === '/home' && !item.open)),
    ),
  })).filter((group) => group.items.length > 0);
}
