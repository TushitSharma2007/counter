import { fetchBillingContext, getMe, listManagedOutlets } from '@repo/db';
import { businessDate } from '@repo/pos-core';
import { cx, formatINR, Icon, Segmented, Select, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, Sparkle } from 'lucide-react';
import { useState } from 'react';
import { HourChart } from '../dashboard/HourChart.tsx';
import { useLiveSummary, useTargets } from '../dashboard/live.ts';
import { Ranked } from '../dashboard/Ranked.tsx';
import { DayTargetSheet, TargetSection, TargetSheet } from '../dashboard/Target.tsx';
import { Ticker } from '../dashboard/Ticker.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { useSubscription } from '../lib/subscription.ts';
import { ago } from '../lib/time.ts';

// The live owner dashboard (CLAUDE.md §5 item 6): today across outlets, on the owner's phone.
// Billing never stops when the back office locks, so neither does this view of it.
export const Route = createFileRoute('/dashboard')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: Dashboard,
});

const MODES = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'card', label: 'Card' },
  { key: 'online', label: 'Zomato, Swiggy' },
] as const;

const weekday = new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'UTC' });

function previousDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

function Dashboard() {
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const first = outlets.data?.[0];
  const context = useQuery({
    queryKey: ['billing-context', first?.id],
    enabled: Boolean(first),
    queryFn: () => fetchBillingContext(db, first?.id ?? ''),
  });
  const dayCloseHour = context.data?.org.dayCloseHour ?? 4;
  const today = businessDate(new Date().toISOString(), dayCloseHour);
  const [which, setWhich] = useState<'today' | 'yesterday'>('today');
  const [outletId, setOutletId] = useState('');
  const day = which === 'today' ? today : previousDay(today);
  const summary = useLiveSummary(first?.orgId, day, outletId || undefined);
  const s = summary.data;
  const targets = useTargets(first?.orgId, day);
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const subscription = useSubscription();
  const canSetTarget = me.data?.role === 'owner' && subscription.data?.state !== 'locked';
  const [targetOpen, setTargetOpen] = useState(false);
  const [dayTargetOpen, setDayTargetOpen] = useState(false);

  const change =
    s && s.lastWeekSalesPaise > 0
      ? (s.salesPaise - s.lastWeekSalesPaise) / s.lastWeekSalesPaise
      : undefined;
  const paidTotal = s ? s.payments.cash + s.payments.upi + s.payments.card + s.payments.online : 0;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Dashboard</span>
        <Link
          to="/snapshot"
          className="ml-auto flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={Sparkle} size={18} />
          Yesterday&rsquo;s snapshot
        </Link>
        <span className="pr-2">
          {summary.isError ? (
            <StatusPill tone="warning" className="!h-6">
              Offline
            </StatusPill>
          ) : (
            <StatusPill tone="success" className="!h-6">
              Live
            </StatusPill>
          )}
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 py-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <Select
            label="Outlet"
            hideLabel
            value={outletId}
            options={[
              { value: '', label: 'All outlets' },
              ...(outlets.data ?? []).map((o) => ({ value: o.id, label: o.name })),
            ]}
            onChange={(e) => {
              setOutletId(e.target.value);
            }}
          />
          <Segmented
            label="Day"
            value={which}
            options={[
              { value: 'today', label: 'Today' },
              { value: 'yesterday', label: 'Yesterday' },
            ]}
            onChange={setWhich}
            className="sm:min-w-56"
          />
        </div>

        {summary.isPending ? <p className="text-ink-2">Adding up the day…</p> : null}
        {summary.isError && !s ? (
          <p className="text-danger">Couldn&rsquo;t load the numbers. Check your connection.</p>
        ) : null}

        {s ? (
          <>
            <section aria-label="Sales" className="border-b border-line-strong pb-5">
              <p className="text-sm text-ink-2">
                Sales {which === 'today' ? 'today' : 'yesterday'}
              </p>
              <p className="num font-display text-3xl font-semibold tracking-tight">
                <Ticker paise={s.salesPaise} />
              </p>
              <p className="num mt-2 text-ink-2">
                {s.bills} {s.bills === 1 ? 'bill' : 'bills'}
                {s.bills > 0
                  ? ` · average ${formatINR(Math.round(s.salesPaise / s.bills / 100) * 100)}`
                  : ''}
                {s.lastBillAt ? ` · last ${ago(s.lastBillAt)}` : ''}
              </p>
              <p className="num mt-1 text-sm text-ink-2">
                {change === undefined ? (
                  `No sales last ${weekday.format(new Date(`${day}T00:00:00Z`))} to compare with`
                ) : (
                  <>
                    <span
                      className={cx('font-medium', change >= 0 ? 'text-success' : 'text-danger')}
                    >
                      {change >= 0 ? 'Up' : 'Down'} {Math.abs(Math.round(change * 100))}%
                    </span>{' '}
                    on last {weekday.format(new Date(`${day}T00:00:00Z`))} (
                    {formatINR(s.lastWeekSalesPaise)})
                  </>
                )}
                {s.voids > 0 ? ` · ${String(s.voids)} voided (${formatINR(s.voidPaise)})` : ''}
              </p>
            </section>

            {targets.data ? (
              <TargetSection
                targets={targets.data}
                outletId={outletId}
                day={day}
                dayLabel={which === 'today' ? 'Today' : 'Yesterday'}
                canSet={canSetTarget}
                onSet={() => {
                  setTargetOpen(true);
                }}
                onSetDay={() => {
                  setDayTargetOpen(true);
                }}
              />
            ) : null}

            <HourChart byHour={s.byHour} dayCloseHour={dayCloseHour} />

            <div className="grid gap-8 md:grid-cols-2">
              {outletId === '' && s.outlets.length > 1 ? (
                <Ranked
                  title="Outlets"
                  empty="No outlets."
                  rows={s.outlets.map((o) => ({
                    key: o.id,
                    label: o.name,
                    detail: `${String(o.bills)} ${o.bills === 1 ? 'bill' : 'bills'}${o.lastBillAt ? `, last ${ago(o.lastBillAt)}` : ''}`,
                    value: formatINR(o.salesPaise),
                    weight: o.salesPaise,
                  }))}
                />
              ) : null}
              <Ranked
                title="Payment mix"
                empty="No payments yet."
                rows={
                  paidTotal === 0
                    ? []
                    : MODES.filter((m) => m.key !== 'online' || s.payments.online > 0).map((m) => ({
                        key: m.key,
                        label: m.label,
                        detail: `${String(Math.round((s.payments[m.key] / paidTotal) * 100))}%`,
                        value: formatINR(s.payments[m.key]),
                        weight: s.payments[m.key],
                      }))
                }
              />
              <Ranked
                title="Top items"
                empty="Nothing sold yet."
                rows={s.topItems.map((t) => ({
                  key: t.name,
                  label: t.name,
                  detail: `${String(t.qty)} sold`,
                  value: formatINR(t.salesPaise),
                  weight: t.salesPaise,
                }))}
              />
            </div>
          </>
        ) : null}
      </main>
      {first ? (
        <TargetSheet
          open={targetOpen}
          orgId={first.orgId}
          day={today}
          targets={targets.data ?? []}
          onClose={() => {
            setTargetOpen(false);
          }}
        />
      ) : null}
      {first ? (
        <DayTargetSheet
          open={dayTargetOpen}
          orgId={first.orgId}
          day={day}
          onClose={() => {
            setDayTargetOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}
