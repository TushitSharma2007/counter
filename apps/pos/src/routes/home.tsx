import { brand } from '@repo/config/brand';
import { getMe, isSignedIn, listManagedOutlets, signOut } from '@repo/db';
import { Avatar, cx, formatINR, Icon, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import {
  ChartNoAxesColumn,
  ChefHat,
  ChevronRight,
  LogOut,
  Settings2,
  Tablet,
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
  const today = useLiveSummary(outlets.data?.[0]?.orgId, businessDate(new Date().toISOString()));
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

      <main className="mx-auto grid w-full max-w-2xl gap-6 px-4 py-6 lg:max-w-3xl lg:px-8">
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
