import { brand } from '@repo/config/brand';
import { getMe, listManagedOutlets, signOut } from '@repo/db';
import { Avatar, cx, formatINR, Icon, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import {
  Armchair,
  Bike,
  BookOpen,
  BookOpenCheck,
  Boxes,
  Building2,
  ChartNoAxesColumn,
  ChefHat,
  ChevronRight,
  Contact,
  FileSpreadsheet,
  Landmark,
  LogOut,
  MessageSquareText,
  Radio,
  ReceiptText,
  Settings2,
  Sparkle,
  Stamp,
  Star,
  Table2,
  Tablet,
  Users,
  UtensilsCrossed,
  Warehouse,
} from 'lucide-react';
import { useState } from 'react';
import { SubscriptionNotice } from '../components/SubscriptionNotice.tsx';
import { db } from '../lib/db.ts';
import { useSubscription } from '../lib/subscription.ts';
import { useLiveSummary } from '../dashboard/live.ts';
import { businessDate } from '@repo/pos-core';
import { BusinessSheet, OutletSheet } from '../settings/SettingsSheets.tsx';
import { TablesSheet } from '../settings/TablesSheet.tsx';
import { AccountsSheet } from '../settings/AccountsSheet.tsx';
import { SheetsSheet } from '../settings/SheetsSheet.tsx';
import { SummarySheet } from '../settings/SummarySheet.tsx';
import { loadDevice } from '../lib/device.ts';
import { forgetPersonal, lastOutlet } from '../lib/personal.ts';

// An owner's or manager's own phone: pick the outlet you're at and bill there, or (soon) see
// every outlet at once. Shared counter tablets never come here.
export const Route = createFileRoute('/home')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/device/setup' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: Home,
});

function Home() {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const places = useQuery({
    queryKey: ['stock-places'],
    queryFn: () => listManagedOutlets(db, { withStore: true }),
  });
  const centralStore = places.data?.find((o) => o.isStore);
  const last = lastOutlet();
  const subscription = useSubscription();
  const today = useLiveSummary(outlets.data?.[0]?.orgId, businessDate(new Date().toISOString()));
  const locked = subscription.data?.state === 'locked';

  const [outletDetails, setOutletDetails] = useState<string>();
  const [businessOpen, setBusinessOpen] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [accountsOpen, setAccountsOpen] = useState(false);
  const [tablesOpen, setTablesOpen] = useState(false);

  const leave = async () => {
    forgetPersonal();
    await signOut(db);
    await navigate({ to: '/login' });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-ink px-4 text-canvas">
        <span className="font-display text-lg font-semibold">{brand.pos.name}</span>
        <div className="ml-auto flex items-center gap-2">
          {me.data ? (
            <>
              <Avatar name={me.data.name} id={me.data.userId} size={32} />
              <div className="hidden leading-tight sm:block">
                <p className="text-sm font-medium">{me.data.name}</p>
                <p className="text-xs text-canvas/60 capitalize">{me.data.role}</p>
              </div>
            </>
          ) : null}
          <button
            type="button"
            onClick={() => void leave()}
            className="ml-1 flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={LogOut} size={18} />
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-6 lg:max-w-7xl lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-10 lg:px-8">
        <div className="flex min-w-0 flex-col gap-6">
          <div>
            <h1 className="text-xl font-semibold">My outlets</h1>
            <p className="text-ink-2">Pick the outlet you&rsquo;re at to bill from this device.</p>
          </div>

          <SubscriptionNotice subscription={subscription.data} />

          <ul className="overflow-hidden rounded-lg border border-line bg-surface">
            <li className="border-b border-line">
              <Link to="/dashboard" className="flex h-20 items-center gap-4 px-4 active:bg-sunken">
                <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                  <Icon icon={ChartNoAxesColumn} size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-md font-semibold">All outlets</p>
                  <p className="num text-sm text-ink-2">
                    {today.data
                      ? `Today ${formatINR(today.data.salesPaise)} · ${String(today.data.bills)} ${today.data.bills === 1 ? 'bill' : 'bills'}`
                      : 'Live sales, hour by hour, across every outlet'}
                  </p>
                </div>
                <Icon icon={ChevronRight} className="text-ink-2" />
              </Link>
            </li>
            {outlets.isPending ? <li className="px-4 py-6 text-ink-2">Loading outlets…</li> : null}
            {outlets.data?.length === 0 && !centralStore ? (
              <li className="px-4 py-6 text-ink-2">
                You don&rsquo;t manage any outlets yet. Ask the owner to add you to one.
              </li>
            ) : null}
            {outlets.data?.map((outlet) => (
              <li key={outlet.id} className="flex items-center border-b border-line last:border-0">
                <Link
                  to="/bill/$outletId"
                  params={{ outletId: outlet.id }}
                  className={cx(
                    'flex h-20 min-w-0 flex-1 items-center gap-4 px-4 active:bg-sunken',
                  )}
                >
                  <span className="num grid size-11 place-items-center rounded-md bg-ink text-sm font-semibold text-canvas">
                    {outlet.code}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="flex items-center gap-2 text-md font-semibold">
                      {outlet.name}
                      {outlet.id === last ? (
                        <StatusPill tone="neutral" className="!h-6 !text-xs">
                          Last used
                        </StatusPill>
                      ) : null}
                    </p>
                    <p className="text-sm text-ink-2">Bill here from this device</p>
                  </div>
                  <Icon icon={ChevronRight} className="text-ink-2" />
                </Link>
                <Link
                  to="/live/$outletId"
                  params={{ outletId: outlet.id }}
                  aria-label={`Kitchen live view, ${outlet.code}`}
                  className="grid size-12 shrink-0 place-items-center rounded-md text-ink-2 active:bg-sunken"
                >
                  <Icon icon={ChefHat} size={20} />
                </Link>
                {me.data?.role === 'owner' && !locked ? (
                  <button
                    type="button"
                    aria-label={`Details of ${outlet.name}`}
                    onClick={() => {
                      setOutletDetails(outlet.id);
                    }}
                    className="mr-2 grid size-12 shrink-0 place-items-center rounded-md text-ink-2 active:bg-sunken"
                  >
                    <Icon icon={Settings2} size={20} />
                  </button>
                ) : null}
              </li>
            ))}
            {centralStore ? (
              <li className="flex items-center border-b border-line last:border-0">
                <Link
                  to="/central-store"
                  className="flex h-20 min-w-0 flex-1 items-center gap-4 px-4 active:bg-sunken"
                >
                  <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                    <Icon icon={Warehouse} size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-md font-semibold">{centralStore.name}</p>
                    <p className="text-sm text-ink-2">
                      Preparation, stock, purchases and sending to outlets
                    </p>
                  </div>
                  <Icon icon={ChevronRight} className="text-ink-2" />
                </Link>
              </li>
            ) : null}
          </ul>
        </div>

        <div hidden={locked} className="min-w-0 lg:row-span-2">
          <h2 className="mb-2 text-sm font-medium tracking-wide text-ink-2 uppercase">Manage</h2>
          <div className="grid gap-2 xl:grid-cols-2">
            {me.data?.role === 'owner' ? (
              <button
                type="button"
                onClick={() => {
                  setBusinessOpen(true);
                }}
                className="flex min-h-20 py-3 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 text-left active:bg-sunken"
              >
                <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                  <Icon icon={Building2} size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-md font-semibold">Business details</p>
                  <p className="text-sm text-ink-2">Name, GSTIN and GST scheme on your bills</p>
                </div>
                <Icon icon={ChevronRight} className="text-ink-2" />
              </button>
            ) : null}
            {me.data?.role === 'owner' ? (
              <button
                type="button"
                onClick={() => {
                  setSummaryOpen(true);
                }}
                className="flex min-h-20 py-3 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 text-left active:bg-sunken"
              >
                <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                  <Icon icon={MessageSquareText} size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-md font-semibold">Daily summary</p>
                  <p className="text-sm text-ink-2">
                    The day&rsquo;s numbers on Telegram and email
                  </p>
                </div>
                <Icon icon={ChevronRight} className="text-ink-2" />
              </button>
            ) : null}
            {me.data?.role === 'owner' ? (
              <button
                type="button"
                onClick={() => {
                  setSheetsOpen(true);
                }}
                className="flex min-h-20 py-3 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 text-left active:bg-sunken"
              >
                <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                  <Icon icon={Table2} size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-md font-semibold">Google Sheets</p>
                  <p className="text-sm text-ink-2">
                    A sheet per outlet: cash, sales, stock and expenses
                  </p>
                </div>
                <Icon icon={ChevronRight} className="text-ink-2" />
              </button>
            ) : null}
            {me.data?.role === 'owner' ? (
              <button
                type="button"
                onClick={() => {
                  setAccountsOpen(true);
                }}
                className="flex min-h-20 py-3 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 text-left active:bg-sunken"
              >
                <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                  <Icon icon={BookOpenCheck} size={22} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-md font-semibold">Accounts for the CA</p>
                  <p className="text-sm text-ink-2">
                    Bank, loans, capital and fixed assets, once a month
                  </p>
                </div>
                <Icon icon={ChevronRight} className="text-ink-2" />
              </button>
            ) : null}
            <Link
              to="/bills"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={ReceiptText} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Bills</p>
                <p className="text-sm text-ink-2">
                  Every counter’s bills by day: reprint, share, void
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/logbook"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={BookOpen} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Log book</p>
                <p className="text-sm text-ink-2">
                  Each day’s cash drawer: opening, cash in and out, short or over
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/reports"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={FileSpreadsheet} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Reports</p>
                <p className="text-sm text-ink-2">
                  Sales by day, item, staff and hour; GST, discounts and voids; CSV and PDF
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/inventory"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Boxes} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Inventory</p>
                <p className="text-sm text-ink-2">
                  Stock, recipes, purchases, wastage and transfers; low-stock list
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/live-outlets"
              className="flex min-h-20 items-center gap-4 rounded-lg border border-line bg-surface px-4 py-3 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Radio} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Live outlets</p>
                <p className="text-sm text-ink-2">
                  Open or closed, live orders, sold out, closing checks, approvals, activity; lock
                  an outlet
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/snapshot"
              className="flex min-h-20 items-center gap-4 rounded-lg border border-line bg-surface px-4 py-3 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Sparkle} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Daily snapshot</p>
                <p className="text-sm text-ink-2">
                  Yesterday against past weeks and the other outlets, in a few cards
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/recipes"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={BookOpen} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Recipes</p>
                <p className="text-sm text-ink-2">
                  What each drink and size uses, how to make it, cost and food cost
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/customers"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Contact} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Customers</p>
                <p className="text-sm text-ink-2">Regulars, new and lapsed; visits and spend</p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/ratings"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Star} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Feedback</p>
                <p className="text-sm text-ink-2">
                  What customers said after scanning the QR on their bill
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/loyalty"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Stamp} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Loyalty card</p>
                <p className="text-sm text-ink-2">
                  Stamps on the customer’s phone from a tap at the counter; rewards
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/platforms"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Bike} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Zomato and Swiggy</p>
                <p className="text-sm text-ink-2">
                  Their prices and commission, and a check of what they paid
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/expenses"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Landmark} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Expenses &amp; profit</p>
                <p className="text-sm text-ink-2">
                  Rent, salaries, purchases; profit and loss by month
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <Link
              to="/menu"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={UtensilsCrossed} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Menu</p>
                <p className="text-sm text-ink-2">
                  {me.data?.role === 'owner'
                    ? 'Items, sizes, add-ons, GST and outlet prices'
                    : 'Mark items sold out at your outlets'}
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
            <button
              type="button"
              onClick={() => {
                setTablesOpen(true);
              }}
              className="flex min-h-20 py-3 w-full items-center gap-4 rounded-lg border border-line bg-surface px-4 text-left active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Armchair} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Tables</p>
                <p className="text-sm text-ink-2">
                  For dine-in: see at the counter which are free, and what’s on each
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </button>
            <Link
              to="/staff"
              className="flex min-h-20 py-3 items-center gap-4 rounded-lg border border-line bg-surface px-4 active:bg-sunken"
            >
              <span className="grid size-11 place-items-center rounded-md bg-sunken text-ink-2">
                <Icon icon={Users} size={22} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-md font-semibold">Staff &amp; devices</p>
                <p className="text-sm text-ink-2">
                  {me.data?.role === 'owner'
                    ? 'Add staff and PINs, pair and revoke counters'
                    : 'Reset cashier PINs, add counters at your outlets'}
                </p>
              </div>
              <Icon icon={ChevronRight} className="text-ink-2" />
            </Link>
          </div>
        </div>

        <section className="flex items-start gap-3 border-t border-line pt-5 lg:col-start-1 lg:self-start">
          <Icon icon={Tablet} size={22} className="mt-0.5 shrink-0 text-ink-2" />
          <div>
            <p className="font-semibold">Setting up a counter (tablet or PC)?</p>
            <p className="text-sm text-ink-2">
              Do this on the tablet or PC that stays at the outlet. Staff then sign in on it with
              their PIN, and you are signed out of it.
            </p>
            <Link
              to="/device/setup"
              className="mt-2 inline-flex h-11 items-center text-sm font-medium text-accent underline underline-offset-4"
            >
              Set up this device as a shared counter
            </Link>
          </div>
        </section>
      </main>
      <OutletSheet
        outletId={outletDetails}
        onClose={() => {
          setOutletDetails(undefined);
        }}
      />
      <SummarySheet
        orgId={outlets.data?.[0]?.orgId}
        open={summaryOpen}
        onClose={() => {
          setSummaryOpen(false);
        }}
      />
      <TablesSheet
        open={tablesOpen}
        outlets={outlets.data ?? []}
        onClose={() => {
          setTablesOpen(false);
        }}
      />
      <AccountsSheet
        open={accountsOpen}
        outlets={outlets.data ?? []}
        today={businessDate(new Date().toISOString())}
        onClose={() => {
          setAccountsOpen(false);
        }}
      />
      <SheetsSheet
        orgId={outlets.data?.[0]?.orgId}
        open={sheetsOpen}
        onClose={() => {
          setSheetsOpen(false);
        }}
      />
      <BusinessSheet
        orgId={outlets.data?.[0]?.orgId}
        open={businessOpen}
        onClose={() => {
          setBusinessOpen(false);
        }}
      />
    </div>
  );
}
