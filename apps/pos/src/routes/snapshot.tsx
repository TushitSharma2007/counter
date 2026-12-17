import { fetchBillingContext, fetchDailySnapshot, listManagedOutlets } from '@repo/db';
import { businessDate } from '@repo/pos-core';
import { Button, cx, formatINR, Icon, StatusPill, toast } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import {
  captureRate,
  groupDays,
  grossSales,
  ordersAov,
  outletStanding,
} from '../dashboard/snapshot.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';

// Daily snapshot: yesterday in a few cards, each against the weeks before or the other outlets.
export const Route = createFileRoute('/snapshot')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: Snapshot,
});

const dayLong = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const weekdayShort = new Intl.DateTimeFormat('en-IN', { weekday: 'short', timeZone: 'UTC' });
const dateShort = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const at = (day: string) => new Date(`${day}T00:00:00Z`);
const pct = (f: number) => `${String(Math.round(Math.abs(f) * 100))}%`;

function previousDay(day: string): string {
  const d = at(day);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** "12% above" or "8% below", as a state pill; nothing to compare says so. */
function Change({ value, against }: { value: number | undefined; against: string }) {
  if (value === undefined)
    return (
      <StatusPill tone="neutral" className="!h-7">
        Nothing to compare with
      </StatusPill>
    );
  if (Math.round(value * 100) === 0)
    return (
      <StatusPill tone="neutral" className="!h-7">
        Same as {against}
      </StatusPill>
    );
  return (
    <StatusPill tone={value > 0 ? 'success' : 'danger'} className="!h-7">
      {pct(value)} {value > 0 ? 'above' : 'below'} {against}
    </StatusPill>
  );
}

function Card({
  step,
  steps,
  title,
  children,
  onSkip,
  onNext,
}: {
  step: number;
  steps: number;
  title: string;
  children: ReactNode;
  onSkip: () => void;
  onNext: () => void;
}) {
  return (
    <section
      aria-label={title}
      className="flex flex-col gap-5 rounded-lg border border-line bg-surface p-5 md:p-7"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-display text-xl font-semibold">{title}</h2>
        <span className="text-sm text-ink-2">
          {step} of {steps}
        </span>
      </div>
      {children}
      <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
        <Button variant="ghost" onClick={onSkip}>
          Skip
        </Button>
        <Button variant="accent" onClick={onNext}>
          Next
        </Button>
      </div>
    </section>
  );
}

/** Four weeks of the same weekday as bars, the day itself in the accent colour. */
function WeekBars({ bars }: { bars: { day: string; salesPaise: number; isDay: boolean }[] }) {
  const max = Math.max(1, ...bars.map((b) => b.salesPaise));
  const label = (i: number, b: { day: string; isDay: boolean }) =>
    b.isDay
      ? 'The day'
      : i === bars.length - 2
        ? `Last ${weekdayShort.format(at(b.day))}`
        : `${String(bars.length - 1 - i)} ${weekdayShort.format(at(b.day))} ago`;
  return (
    <figure aria-label="Sales on the same weekday, four weeks">
      <div className="flex h-44 items-end gap-3 border-b border-line-strong">
        {bars.map((b) => (
          <div
            key={b.day}
            className="flex h-full flex-1 flex-col items-center justify-end gap-1"
            title={`${dateShort.format(at(b.day))}: ${formatINR(b.salesPaise)}`}
          >
            <span className="num text-sm text-ink-2">{formatINR(b.salesPaise)}</span>
            <div
              className={cx('w-full max-w-16 rounded-t', b.isDay ? 'bg-accent' : 'bg-line-strong')}
              style={{ height: `${String(Math.max(2, (b.salesPaise / max) * 100))}%` }}
            />
          </div>
        ))}
      </div>
      <figcaption className="mt-2 flex gap-3">
        {bars.map((b, i) => (
          <span key={b.day} className="flex-1 text-center text-sm text-ink-2">
            {label(i, b)}
            <span className="block text-xs">{dateShort.format(at(b.day))}</span>
          </span>
        ))}
      </figcaption>
    </figure>
  );
}

/** A share as a ring, the share in the accent colour, the figure in the middle. */
function Donut({ share, caption }: { share: number | undefined; caption: string }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  return (
    <figure className="relative grid size-40 shrink-0 place-items-center" aria-label={caption}>
      <svg viewBox="0 0 128 128" className="absolute inset-0 -rotate-90">
        <circle cx="64" cy="64" r={r} fill="none" strokeWidth="14" className="stroke-sunken" />
        {share !== undefined && share > 0 ? (
          <circle
            cx="64"
            cy="64"
            r={r}
            fill="none"
            strokeWidth="14"
            strokeLinecap="round"
            className="stroke-accent"
            strokeDasharray={`${String(c * share)} ${String(c)}`}
          />
        ) : null}
      </svg>
      <figcaption className="text-center">
        <span className="num block font-display text-3xl font-semibold">
          {share === undefined ? '—' : pct(share)}
        </span>
        <span className="text-xs text-ink-2">{caption}</span>
      </figcaption>
    </figure>
  );
}

function Snapshot() {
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
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour ?? 4);
  const day = previousDay(today);
  const snap = useQuery({
    queryKey: ['daily-snapshot', first?.orgId, day],
    enabled: Boolean(first) && context.isSuccess,
    queryFn: () => fetchDailySnapshot(db, { orgId: first?.orgId ?? '', day }),
  });
  const [step, setStep] = useState(0);

  const rows = snap.data ?? [];
  const group = groupDays(rows);
  const gross = grossSales(group);
  const standing = outletStanding(rows);
  const orders = ordersAov(group);
  const groupRate = captureRate(group[0]);
  const weekday = weekdayShort.format(at(day));

  const cards: { title: string; body: ReactNode }[] = [
    {
      title: 'Gross sales',
      body: (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-sm text-ink-2">{dayLong.format(at(day))}</p>
              <p className="num font-display text-3xl font-semibold tracking-tight">
                {formatINR(gross.salesPaise)}
              </p>
            </div>
            <div className="flex flex-col items-end gap-1">
              <Change value={gross.change} against={`the 4-week ${weekday} average`} />
              <span className="num text-sm text-ink-2">
                Average {formatINR(gross.averagePaise)}
              </span>
            </div>
          </div>
          <WeekBars bars={gross.bars} />
        </>
      ),
    },
    ...(rows.length > 1
      ? [
          {
            title: 'Outlet performance',
            body: (
              <>
                <p className="text-ink-2">
                  Each outlet against the average outlet,{' '}
                  <span className="num font-medium text-ink">
                    {formatINR(standing.averagePaise)}
                  </span>
                  .
                </p>
                <ol className="flex flex-col">
                  {standing.rows.map((r) => {
                    const max = Math.max(1, ...standing.rows.map((x) => x.salesPaise));
                    return (
                      <li key={r.id} className="border-b border-line py-3 last:border-0">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-medium">{r.name}</span>
                          <span className="flex items-center gap-3">
                            <span className="num font-medium">{formatINR(r.salesPaise)}</span>
                            <Change value={r.change} against="average" />
                          </span>
                        </div>
                        <div aria-hidden className="mt-2 h-1.5 rounded-full bg-sunken">
                          <div
                            className="h-1.5 rounded-full bg-accent"
                            style={{ width: `${String((r.salesPaise / max) * 100)}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </>
            ),
          },
        ]
      : []),
    {
      title: 'Orders and average order',
      body: (
        <>
          <p className="text-ink-2">Against last {weekday}.</p>
          <dl className="grid gap-5 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 border-t border-line pt-4">
              <dt className="text-sm text-ink-2">Orders</dt>
              <dd className="num font-display text-3xl font-semibold tracking-tight">
                {orders.bills}
              </dd>
              <dd className="num text-sm text-ink-2">
                Last {weekday}: {orders.lastWeekBills}
              </dd>
              <dd>
                <Change value={orders.billsChange} against={`last ${weekday}`} />
              </dd>
            </div>
            <div className="flex flex-col gap-1.5 border-t border-line pt-4">
              <dt className="text-sm text-ink-2">Average order value</dt>
              <dd className="num font-display text-3xl font-semibold tracking-tight">
                {formatINR(orders.aovPaise)}
              </dd>
              <dd className="num text-sm text-ink-2">
                Last {weekday}: {formatINR(orders.lastWeekAovPaise)}
              </dd>
              <dd>
                <Change value={orders.aovChange} against={`last ${weekday}`} />
              </dd>
            </div>
          </dl>
        </>
      ),
    },
    {
      title: 'Customer numbers',
      body: (
        <>
          <p className="text-ink-2">
            How many counter bills had the customer&rsquo;s mobile number. More numbers mean more
            loyalty cards and more customers you can reach. Zomato and Swiggy bills are left out.
          </p>
          <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start">
            <Donut share={groupRate} caption={rows.length > 1 ? 'all outlets' : 'of bills'} />
            <ol className="flex w-full flex-col">
              {rows.map((o) => {
                const rate = captureRate(o.days[0]);
                const d = o.days[0];
                return (
                  <li
                    key={o.id}
                    className="flex flex-wrap items-center justify-between gap-2 border-b border-line py-3 last:border-0"
                  >
                    <span>
                      <span className="font-medium">{o.name}</span>
                      <span className="num block text-sm text-ink-2">
                        {d?.withPhone ?? 0} of {d?.counterBills ?? 0} bills
                      </span>
                    </span>
                    <span className="flex items-center gap-3">
                      <span className="num font-medium">
                        {rate === undefined ? '—' : pct(rate)}
                      </span>
                      {rows.length > 1 && rate !== undefined && groupRate !== undefined ? (
                        <Change
                          value={groupRate > 0 ? (rate - groupRate) / groupRate : undefined}
                          against="all outlets"
                        />
                      ) : null}
                    </span>
                  </li>
                );
              })}
            </ol>
          </div>
        </>
      ),
    },
  ];

  const done = step >= cards.length;
  const card = cards[step];

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/dashboard"
          className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          Dashboard
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Daily snapshot</span>
      </header>

      <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 px-4 py-6">
        <div className="flex items-center gap-2" aria-hidden>
          {[...cards, null].map((_, i) => (
            <span
              key={i}
              className={cx('h-1 flex-1 rounded-full', i <= step ? 'bg-accent' : 'bg-sunken')}
            />
          ))}
        </div>
        <p className="text-sm text-ink-2">Yesterday, {dayLong.format(at(day))}</p>

        {snap.isError ? (
          <p className="rounded-lg border border-line bg-surface p-5 text-ink-2">
            Can&rsquo;t load the snapshot right now. Check the internet and open it again.
          </p>
        ) : !snap.data ? (
          <p className="p-5 text-ink-2">Adding up yesterday…</p>
        ) : card && !done ? (
          <Card
            key={card.title}
            step={step + 1}
            steps={cards.length}
            title={card.title}
            onSkip={() => {
              setStep(cards.length);
            }}
            onNext={() => {
              setStep(step + 1);
            }}
          >
            {card.body}
          </Card>
        ) : (
          <section
            aria-label="All caught up"
            className="flex flex-col items-center gap-4 rounded-lg border border-line bg-surface px-5 py-10 text-center"
          >
            <h2 className="font-display text-2xl font-semibold">All caught up</h2>
            <p className="max-w-md text-ink-2">That&rsquo;s yesterday. Was this snapshot useful?</p>
            <div className="flex gap-3">
              <Button
                aria-label="Useful"
                onClick={() => {
                  localStorage.setItem('counter.snapshot.useful', 'yes');
                  toast({ title: 'Thanks, noted', tone: 'success' });
                }}
              >
                <Icon icon={ThumbsUp} size={20} />
              </Button>
              <Button
                aria-label="Not useful"
                onClick={() => {
                  localStorage.setItem('counter.snapshot.useful', 'no');
                  toast({ title: 'Thanks, noted', tone: 'success' });
                }}
              >
                <Icon icon={ThumbsDown} size={20} />
              </Button>
            </div>
            <div className="flex flex-wrap justify-center gap-3">
              <Button
                variant="ghost"
                onClick={() => {
                  setStep(0);
                }}
              >
                See it again
              </Button>
              <Link
                to="/dashboard"
                className="inline-flex h-12 items-center rounded-md bg-accent px-5 font-medium text-on-accent"
              >
                Return to dashboard
              </Link>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
