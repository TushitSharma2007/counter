import { fetchBillingContext, getMe, isSignedIn, listManagedOutlets } from '@repo/db';
import type { DashboardRange } from '@repo/db';
import { businessDate } from '@repo/pos-core';
import { cx, formatINR, Icon, Segmented, Select, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowDownRight, ArrowLeft, ArrowUpRight, Sparkle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { DayChart } from '../dashboard/DayChart.tsx';
import { HourChart } from '../dashboard/HourChart.tsx';
import { useLiveSummary, useRange, useTargets } from '../dashboard/live.ts';
import { change, compareLabel, RANGES, rangeDays, type RangeKey } from '../dashboard/range.ts';
import { Ranked } from '../dashboard/Ranked.tsx';
import { DayTargetSheet, TargetSection, TargetSheet } from '../dashboard/Target.tsx';
import { Ticker } from '../dashboard/Ticker.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { useSubscription } from '../lib/subscription.ts';
import { ago } from '../lib/time.ts';

// The owner dashboard (CLAUDE.md §5 item 6): a day or a run of days across outlets, live.
// Billing never stops when the back office locks, so neither does this view of it.
export const Route = createFileRoute('/dashboard')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    if (!(await isSignedIn(db))) throw redirect({ to: '/login' });
  },
  component: Dashboard,
});

const MODES = [
  { key: 'cash', label: 'Cash' },
  { key: 'upi', label: 'UPI' },
  { key: 'card', label: 'Card' },
  { key: 'online', label: 'Zomato and Swiggy' },
  { key: 'due', label: 'On due' },
  { key: 'advance', label: 'From advances' },
] as const;

const TYPES: Record<string, string> = {
  takeaway: 'Takeaway',
  counter: 'Counter',
  dine_in: 'Dine-in',
  delivery: 'Delivery',
  zomato: 'Zomato',
  swiggy: 'Swiggy',
};

const pct = (n: number) => `${String(Math.round(n * 100))}%`;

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
  const [which, setWhich] = useState<RangeKey>('today');
  const [outletId, setOutletId] = useState('');
  const [itemView, setItemView] = useState<'top' | 'low'>('top');
  const { from, to } = rangeDays(which, today);
  const oneDay = from === to;
  // The hourly view and the live "last bill" only make sense for one day.
  const live = useLiveSummary(first?.orgId, oneDay ? from : today, outletId || undefined);
  const range = useRange(first?.orgId, from, to, outletId || undefined);
  const r = range.data;
  const targets = useTargets(first?.orgId, from);
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const subscription = useSubscription();
  const canSetTarget = me.data?.role === 'owner' && subscription.data?.state !== 'locked';
  const [targetOpen, setTargetOpen] = useState(false);
  const [dayTargetOpen, setDayTargetOpen] = useState(false);

  // One day is compared with the same weekday last week; a run with the run before it.
  const before = r ? compareWith(r, oneDay) : undefined;
  const avg = r && r.bills > 0 ? r.salesPaise / r.bills : 0;
  const prevAvg = before && before.bills > 0 ? before.salesPaise / before.bills : 0;
  const against = compareLabel(which, from);
  const paidTotal = r ? MODES.reduce((sum, m) => sum + r.payments[m.key], 0) : 0;
  const rangeLabel = RANGES.find((x) => x.value === which)?.label ?? '';

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium whitespace-nowrap active:bg-canvas/10 lg:hidden"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Dashboard</span>
        <Link
          to="/snapshot"
          aria-label="Yesterday’s snapshot"
          className="ml-auto flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={Sparkle} size={18} />
          <span className="hidden sm:inline">Yesterday&rsquo;s snapshot</span>
        </Link>
        <span className="pr-2">
          {range.isError ? (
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

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5 lg:px-6">
        <div className="grid gap-3 md:grid-cols-[minmax(0,16rem)_1fr]">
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
          <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
            <Segmented
              label="Dates"
              value={which}
              options={RANGES.map((x) => ({ value: x.value, label: x.label }))}
              onChange={setWhich}
              className="min-w-[32rem]"
            />
          </div>
        </div>

        {range.isPending ? <p className="text-ink-2">Adding up the numbers…</p> : null}
        {range.isError && !r ? (
          <p className="text-danger">Couldn&rsquo;t load the numbers. Check your connection.</p>
        ) : null}

        {r ? (
          <>
            <section
              aria-label="Key numbers"
              className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3 xl:grid-cols-6"
            >
              <Kpi
                label="Gross sales"
                value={
                  oneDay && which === 'today' ? (
                    <Ticker paise={r.salesPaise} />
                  ) : (
                    formatINR(r.salesPaise)
                  )
                }
                delta={before ? change(r.salesPaise, before.salesPaise) : undefined}
                against={against}
                big
              />
              <Kpi
                label="Net sales"
                value={formatINR(r.salesPaise - r.taxPaise)}
                note="Without GST"
              />
              <Kpi
                label="Bills"
                value={String(r.bills)}
                delta={before ? change(r.bills, before.bills) : undefined}
                against={against}
              />
              <Kpi
                label="Average bill"
                value={formatINR(Math.round(avg / 100) * 100)}
                delta={change(avg, prevAvg)}
                against={against}
              />
              <Kpi
                label="Discounts"
                value={formatINR(r.discountPaise)}
                note={
                  r.salesPaise > 0
                    ? `${pct(r.discountPaise / (r.salesPaise + r.discountPaise))} of sales`
                    : undefined
                }
              />
              <Kpi
                label="Cash collected"
                value={formatINR(r.payments.cash)}
                note={paidTotal > 0 ? `${pct(r.payments.cash / paidTotal)} of payments` : undefined}
              />
            </section>
            <p className="num -mt-2 text-sm text-ink-2">
              {rangeLabel}
              {oneDay && live.data?.lastBillAt ? ` · last bill ${ago(live.data.lastBillAt)}` : ''}
              {r.voids > 0 ? ` · ${String(r.voids)} voided (${formatINR(r.voidPaise)})` : ''}
              {r.taxPaise > 0 ? ` · GST ${formatINR(r.taxPaise)}` : ''}
            </p>

            <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Panel>
                {oneDay && live.data ? (
                  <HourChart byHour={live.data.byHour} dayCloseHour={dayCloseHour} />
                ) : null}
                <div className={cx(oneDay && 'mt-6 border-t border-line pt-4')}>
                  <DayChart byDay={r.byDay} from={from} />
                </div>
              </Panel>
              <Panel>
                <Ranked
                  title="How bills were paid"
                  empty="No payments yet."
                  rows={
                    paidTotal === 0
                      ? []
                      : MODES.filter(
                          (m) => r.payments[m.key] > 0 || m.key === 'cash' || m.key === 'upi',
                        ).map((m) => ({
                          key: m.key,
                          label: m.label,
                          detail: pct(r.payments[m.key] / paidTotal),
                          value: formatINR(r.payments[m.key]),
                          weight: r.payments[m.key],
                        }))
                  }
                />
              </Panel>
            </div>

            <OrderTypes byType={r.byType} salesPaise={r.salesPaise} />

            {oneDay && targets.data ? (
              <Panel>
                <TargetSection
                  targets={targets.data}
                  outletId={outletId}
                  day={from}
                  dayLabel={which === 'today' ? 'Today' : 'Yesterday'}
                  canSet={canSetTarget}
                  onSet={() => {
                    setTargetOpen(true);
                  }}
                  onSetDay={() => {
                    setDayTargetOpen(true);
                  }}
                />
              </Panel>
            ) : null}

            <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
              {outletId === '' && r.outlets.length > 1 ? (
                <Panel>
                  <Ranked
                    title="Outlets"
                    empty="No outlets."
                    rows={r.outlets.map((o) => ({
                      key: o.id,
                      label: o.name,
                      detail: `${String(o.bills)} ${o.bills === 1 ? 'bill' : 'bills'}${
                        r.salesPaise > 0 ? `, ${pct(o.salesPaise / r.salesPaise)}` : ''
                      }`,
                      value: formatINR(o.salesPaise),
                      weight: o.salesPaise,
                    }))}
                  />
                </Panel>
              ) : null}
              <Panel>
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 className="font-semibold">Items</h2>
                  <Segmented
                    label="Items"
                    value={itemView}
                    options={[
                      { value: 'top', label: 'Best selling' },
                      { value: 'low', label: 'Slowest' },
                    ]}
                    onChange={setItemView}
                    className="w-64"
                  />
                </div>
                <Ranked
                  title={itemView === 'top' ? 'Best selling items' : 'Slowest items'}
                  hideTitle
                  empty="Nothing sold yet."
                  rows={(itemView === 'top' ? r.topItems : r.lowItems).map((t) => ({
                    key: t.name,
                    label: t.name,
                    detail: `${String(t.qty)} sold`,
                    value: formatINR(t.salesPaise),
                    weight: itemView === 'top' ? t.salesPaise : t.qty,
                  }))}
                />
              </Panel>
              <Panel>
                <h2 className="mb-1 font-semibold">Money out</h2>
                <dl className="num">
                  <Line label="Expenses" value={formatINR(r.expensesPaise)}>
                    <Link
                      to="/expenses"
                      className="text-sm text-accent underline underline-offset-4"
                    >
                      Open
                    </Link>
                  </Line>
                  <Line label="Discounts given" value={formatINR(r.discountPaise)} />
                  <Line
                    label={`Voided · ${String(r.voids)} ${r.voids === 1 ? 'bill' : 'bills'}`}
                    value={formatINR(r.voidPaise)}
                  />
                  <Line
                    label="Sales less expenses"
                    value={formatINR(r.salesPaise - r.taxPaise - r.expensesPaise)}
                    strong
                  />
                </dl>
                <p className="mt-2 text-sm text-ink-2">
                  Net of GST, before the cost of stock. Profit by item is under Expenses &amp;
                  profit.
                </p>
              </Panel>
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
          day={from}
          onClose={() => {
            setDayTargetOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

/** One day: the same weekday a week before (from the trend). A run: the run just before it. */
function compareWith(r: DashboardRange, oneDay: boolean) {
  if (!oneDay) return { salesPaise: r.prevSalesPaise, bills: r.prevBills };
  const lastWeek = r.byDay[r.byDay.length - 8];
  return lastWeek ? { salesPaise: lastWeek.salesPaise, bills: lastWeek.bills } : undefined;
}

function Panel({ children }: { children: ReactNode }) {
  return <section className="rounded-lg border border-line bg-surface p-4">{children}</section>;
}

function Kpi({
  label,
  value,
  delta,
  against,
  note,
  big,
}: {
  label: string;
  value: ReactNode;
  delta?: number | undefined;
  against?: string;
  note?: string | undefined;
  big?: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="-mr-px -mb-px flex min-w-0 flex-col gap-1 border-r border-b border-line p-4"
    >
      <span className="text-sm text-ink-2">{label}</span>
      <span
        className={cx(
          'num truncate font-display font-semibold tracking-tight',
          big ? 'text-2xl' : 'text-xl',
        )}
      >
        {value}
      </span>
      {delta !== undefined ? (
        <span
          className={cx(
            'num flex items-center gap-0.5 text-xs',
            delta >= 0 ? 'text-success' : 'text-danger',
          )}
          title={`Against ${against ?? ''}`}
        >
          <Icon icon={delta >= 0 ? ArrowUpRight : ArrowDownRight} size={14} />
          {pct(Math.abs(delta))}
          <span className="truncate text-ink-2">&nbsp;on {against}</span>
        </span>
      ) : (
        <span className="truncate text-xs text-ink-2">
          {note ?? (against ? 'Nothing to compare yet' : '')}
        </span>
      )}
    </div>
  );
}

function Line({
  label,
  value,
  strong,
  children,
}: {
  label: string;
  value: string;
  strong?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line py-2.5 last:border-0">
      <dt className={cx('flex items-baseline gap-2', strong && 'font-semibold')}>
        {label}
        {children}
      </dt>
      <dd className={cx('font-medium', strong && 'font-semibold')}>{value}</dd>
    </div>
  );
}

/** Each kind of order (Zomato and Swiggy apart), with its share of sales. */
function OrderTypes({
  byType,
  salesPaise,
}: {
  byType: DashboardRange['byType'];
  salesPaise: number;
}) {
  return (
    <section aria-label="Order types">
      <h2 className="mb-2 font-semibold">Order types</h2>
      {byType.length === 0 ? (
        <p className="text-sm text-ink-2">No bills yet.</p>
      ) : (
        <ul className="grid grid-cols-2 overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-3 xl:grid-cols-6">
          {byType.map((t) => {
            const share = salesPaise > 0 ? t.salesPaise / salesPaise : 0;
            return (
              <li
                key={t.type}
                className="-mr-px -mb-px flex flex-col gap-1 border-r border-b border-line p-4"
              >
                <span className="text-sm text-ink-2">{TYPES[t.type] ?? t.type}</span>
                <span className="num text-lg font-semibold">{formatINR(t.salesPaise)}</span>
                <span className="num text-xs text-ink-2">
                  {t.bills} {t.bills === 1 ? 'bill' : 'bills'} · {pct(share)}
                </span>
                <span aria-hidden className="mt-1 h-1 rounded-full bg-sunken">
                  <span
                    className="block h-1 rounded-full bg-accent"
                    style={{ width: `${String(share * 100)}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
