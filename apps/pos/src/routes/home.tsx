import { brand } from '@repo/config/brand';
import { fetchOutletStatus, getMe, isSignedIn, listManagedOutlets, signOut } from '@repo/db';
import type { OutletNow, OutletStatus, SalesSummary } from '@repo/db';
import { Avatar, cx, formatINR, Icon, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import {
  ArrowDownRight,
  ArrowUpRight,
  BellRing,
  ChefHat,
  ChevronRight,
  LogOut,
  Settings2,
  Tablet,
  Warehouse,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { OutletState } from '../components/OutletState.tsx';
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
import { ago } from '../lib/time.ts';
import { HOME_SHEETS } from '../components/owner-nav.ts';
import { NavLink } from '../components/OwnerShell.tsx';
import { useOwnerNav } from '../components/use-owner-nav.ts';
import { z } from 'zod';
import { forgetPersonal, lastOutlet } from '../lib/personal.ts';

// An owner's or manager's own phone: pick the outlet you're at and bill there, or (soon) see
// every outlet at once. Shared counter tablets never come here.
export const Route = createFileRoute('/home')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/device/setup' });
    if (!(await isSignedIn(db))) throw redirect({ to: '/login' });
  },
  validateSearch: z.object({ open: z.enum(HOME_SHEETS).optional().catch(undefined) }),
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
  const orgId = outlets.data?.[0]?.orgId;
  const today = useLiveSummary(orgId, businessDate(new Date().toISOString()));
  const status = useQuery({
    queryKey: ['outlet-status', orgId],
    enabled: Boolean(orgId),
    queryFn: () => fetchOutletStatus(db, orgId ?? ''),
    refetchInterval: 60_000,
  });
  const locked = subscription.data?.state === 'locked';

  const [outletDetails, setOutletDetails] = useState<string>();
  const { open } = Route.useSearch();
  const { groups } = useOwnerNav();
  const close = () => void navigate({ to: '/home', search: {}, replace: true });

  const leave = async () => {
    forgetPersonal();
    await signOut(db);
    await navigate({ to: '/login' });
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-ink px-4 text-canvas lg:hidden">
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

      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-6 lg:max-w-5xl lg:px-8">
        <div className="flex min-w-0 flex-col gap-6">
          <div>
            <h1 className="text-xl font-semibold">My outlets</h1>
            <p className="text-ink-2">
              How every outlet is doing now. Pick the one you&rsquo;re at to bill from this device.
            </p>
          </div>

          <SubscriptionNotice subscription={subscription.data} />

          <TodayStrip today={today.data} />

          <NeedsALook status={status.data} />

          <ul
            aria-label="Outlets"
            className="overflow-hidden rounded-lg border border-line bg-surface"
          >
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
                    'flex min-h-20 min-w-0 flex-1 items-center gap-4 px-4 py-3 active:bg-sunken',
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
                    <OutletLine now={status.data?.outlets.find((o) => o.id === outlet.id)} />
                  </div>
                  <span className="hidden h-10 shrink-0 items-center gap-1 rounded-md border border-line-strong px-3 text-sm font-medium sm:flex">
                    Bill here
                    <Icon icon={ChevronRight} size={16} />
                  </span>
                  <span className="sr-only sm:hidden">Bill here</span>
                  <Icon icon={ChevronRight} className="text-ink-2 sm:hidden" />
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
                  className="flex min-h-20 min-w-0 flex-1 items-center gap-4 px-4 py-3 active:bg-sunken"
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

        <nav aria-label="Back office" className="flex min-w-0 flex-col gap-5 lg:hidden">
          {groups.map((group) => (
            <div key={group.title}>
              <h2 className="mb-2 text-sm font-medium tracking-wide text-ink-2 uppercase">
                {group.title}
              </h2>
              <ul className="overflow-hidden rounded-lg border border-line bg-surface">
                {group.items
                  .filter((item) => item.to !== '/home' || item.open)
                  .map((item) => (
                    <li key={item.label} className="border-b border-line last:border-0">
                      <NavLink
                        item={item}
                        className="flex min-h-14 items-center gap-3 px-4 py-2 active:bg-sunken"
                      >
                        <Icon icon={item.icon} size={20} className="shrink-0 text-ink-2" />
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{item.label}</span>
                          <span className="block truncate text-sm text-ink-2">{item.hint}</span>
                        </span>
                        <Icon icon={ChevronRight} size={18} className="text-ink-2" />
                      </NavLink>
                    </li>
                  ))}
              </ul>
            </div>
          ))}
        </nav>
        <section className="flex items-start gap-3 border-t border-line pt-5">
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
      <SummarySheet orgId={outlets.data?.[0]?.orgId} open={open === 'summary'} onClose={close} />
      <TablesSheet open={open === 'tables'} outlets={outlets.data ?? []} onClose={close} />
      <AccountsSheet
        open={open === 'accounts'}
        outlets={outlets.data ?? []}
        today={businessDate(new Date().toISOString())}
        onClose={close}
      />
      <SheetsSheet orgId={outlets.data?.[0]?.orgId} open={open === 'sheets'} onClose={close} />
      <BusinessSheet orgId={outlets.data?.[0]?.orgId} open={open === 'business'} onClose={close} />
    </div>
  );
}

/** Today across every outlet, compared with the same day last week; opens the dashboard. */
function TodayStrip({ today }: { today: SalesSummary | undefined }) {
  const delta =
    today && today.lastWeekSalesPaise > 0
      ? (today.salesPaise - today.lastWeekSalesPaise) / today.lastWeekSalesPaise
      : undefined;
  const avg = today && today.bills > 0 ? Math.round(today.salesPaise / today.bills / 100) * 100 : 0;
  return (
    <Link
      to="/dashboard"
      aria-label="All outlets today: open the dashboard"
      className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface active:bg-sunken sm:grid-cols-4"
    >
      <Cell label="Sales today" value={today ? formatINR(today.salesPaise) : '…'} big>
        {delta === undefined ? (
          <span className="text-ink-2">Nothing to compare yet</span>
        ) : (
          <span
            className={cx('flex items-center gap-0.5', delta >= 0 ? 'text-success' : 'text-danger')}
          >
            <Icon icon={delta >= 0 ? ArrowUpRight : ArrowDownRight} size={14} />
            {Math.abs(Math.round(delta * 100))}%
            <span className="text-ink-2">&nbsp;on last week</span>
          </span>
        )}
      </Cell>
      <Cell label="Bills" value={today ? String(today.bills) : '…'}>
        <span className="text-ink-2">
          {today?.lastBillAt ? `Last bill ${ago(today.lastBillAt)}` : 'None yet today'}
        </span>
      </Cell>
      <Cell label="Average bill" value={today ? formatINR(avg) : '…'}>
        <span className="text-ink-2">
          {today && today.voids > 0 ? `${String(today.voids)} voided` : 'No voids'}
        </span>
      </Cell>
      <Cell label="Cash" value={today ? formatINR(today.payments.cash) : '…'}>
        <span className="flex items-center gap-1 text-accent">
          Dashboard
          <Icon icon={ChevronRight} size={14} />
        </span>
      </Cell>
    </Link>
  );
}

function Cell({
  label,
  value,
  big,
  children,
}: {
  label: string;
  value: string;
  big?: boolean;
  children: ReactNode;
}) {
  return (
    <span className="-mr-px -mb-px flex min-w-0 flex-col gap-1 border-r border-b border-line p-4">
      <span className="text-sm text-ink-2">{label}</span>
      <span
        className={cx(
          'num truncate font-display font-semibold tracking-tight',
          big ? 'text-2xl' : 'text-xl',
        )}
      >
        {value}
      </span>
      <span className="num truncate text-xs">{children}</span>
    </span>
  );
}

/** Open or closed, and today's sales, under an outlet's name. */
function OutletLine({ now }: { now: OutletNow | undefined }) {
  if (!now) return <p className="text-sm text-ink-2">Bill here from this device</p>;
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
      <OutletState o={now} />
      <span className="num text-sm text-ink-2">
        {formatINR(now.salesPaise)} · {now.bills} {now.bills === 1 ? 'bill' : 'bills'}
        {now.running > 0 ? ` · ${String(now.running)} running` : ''}
      </span>
    </div>
  );
}

/** What wants the owner's attention now, each a tap from where to sort it. */
const shortDay = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

function NeedsALook({ status }: { status: OutletStatus | undefined }) {
  if (!status) return null;
  const items: { key: string; text: string; tab: 'status' | 'soldout' | 'approvals' }[] = [];
  if (status.awaitingApproval > 0)
    items.push({
      key: 'po',
      text: `${String(status.awaitingApproval)} stock ${status.awaitingApproval === 1 ? 'order waits' : 'orders wait'} for your approval`,
      tab: 'approvals',
    });
  for (const o of status.outlets) {
    if (o.lockedAt) items.push({ key: `lock-${o.id}`, text: `${o.name} is locked`, tab: 'status' });
    for (const d of o.oldDrawers)
      items.push({
        key: `old-${o.id}-${d.code}-${d.day}`,
        text: `${o.name} ${d.code} never closed ${shortDay.format(new Date(`${d.day}T12:00:00+05:30`))}: close it on that counter`,
        tab: 'status',
      });
    if (o.syncFailed > 0)
      items.push({
        key: `sync-${o.id}`,
        text: `${o.name}: ${String(o.syncFailed)} ${o.syncFailed === 1 ? 'entry' : 'entries'} the server refused, see Bills on that counter`,
        tab: 'status',
      });
    if (o.soldOut > 0)
      items.push({
        key: `so-${o.id}`,
        text: `${String(o.soldOut)} ${o.soldOut === 1 ? 'item' : 'items'} sold out at ${o.name}`,
        tab: 'soldout',
      });
  }
  if (items.length === 0) return null;
  return (
    <section
      aria-label="Needs a look"
      className="rounded-lg border border-warning/40 bg-warning-soft"
    >
      <h2 className="flex items-center gap-2 px-4 pt-3 text-sm font-semibold text-warning">
        <Icon icon={BellRing} size={16} />
        Needs a look
      </h2>
      <ul className="px-1 pb-1">
        {items.map((i) => (
          <li key={i.key}>
            <Link
              to="/live-outlets"
              search={{ tab: i.tab }}
              className="flex min-h-11 items-center justify-between gap-3 rounded-md px-3 text-sm active:bg-sunken"
            >
              {i.text}
              <Icon icon={ChevronRight} size={16} className="shrink-0 text-ink-2" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
