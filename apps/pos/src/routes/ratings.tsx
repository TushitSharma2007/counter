import { fetchBillingContext, fetchFeedback, listManagedOutlets } from '@repo/db';
import { businessDate } from '@repo/pos-core';
import { cx, formatINR, Icon, Segmented, Select } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, MessageCircle, Star } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { presetRange, RANGES, type RangeKey } from '../lib/range.ts';
import { requireBackOffice } from '../lib/subscription.ts';

// What customers said, from the QR on their bill. The owner checks it on the phone.
export const Route = createFileRoute('/ratings')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: RatingsPage,
});

type Preset = Exclude<RangeKey, 'custom'>;
const PRESETS = RANGES.filter(
  (r) => r.value === 'week' || r.value === 'month' || r.value === 'lastMonth',
) as {
  value: Preset;
  label: string;
}[];

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function Stars({ rating }: { rating: number }) {
  return (
    <span role="img" aria-label={`${String(rating)} of 5 stars`} className="flex gap-0.5">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star
          key={n}
          size={16}
          strokeWidth={1.5}
          aria-hidden
          className={cx(n <= rating ? 'fill-accent text-accent' : 'text-ink-3')}
        />
      ))}
    </span>
  );
}

function RatingsPage() {
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const first = outlets.data?.[0];
  const context = useQuery({
    queryKey: ['billing-context', first?.id],
    enabled: first !== undefined,
    queryFn: () => fetchBillingContext(db, first?.id ?? ''),
  });
  const [rangeKey, setRangeKey] = useState<Preset>('month');
  const [outletId, setOutletId] = useState('');
  const [show, setShow] = useState<'all' | 'low' | 'comments'>('all');
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour);
  const range = presetRange(rangeKey, today);
  const orgId = first?.orgId;
  const report = useQuery({
    queryKey: ['feedback', orgId, range.from, range.to, outletId],
    enabled: orgId !== undefined,
    queryFn: () =>
      fetchFeedback(db, {
        orgId: orgId ?? '',
        from: range.from,
        to: range.to,
        ...(outletId ? { outletId } : {}),
      }),
  });

  const counts = report.data?.counts ?? [0, 0, 0, 0, 0];
  const total = counts.reduce((a, b) => a + b, 0);
  const average = total > 0 ? counts.reduce((sum, n, i) => sum + n * (i + 1), 0) / total : 0;
  const most = Math.max(1, ...counts);
  const latest = (report.data?.latest ?? []).filter(
    (f) => show === 'all' || (show === 'low' ? f.rating <= 3 : f.comment !== null),
  );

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
        <span className="ml-2 font-display text-lg font-semibold">Feedback</span>
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-5 lg:max-w-5xl lg:px-8">
        <div className="grid gap-3 sm:grid-cols-[1fr_16rem]">
          <Segmented label="Days" value={rangeKey} options={PRESETS} onChange={setRangeKey} />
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
        </div>

        {report.isPending ? <p className="text-ink-2">Loading…</p> : null}
        {report.isError ? (
          <p className="text-danger">Couldn’t load. Check your connection and try again.</p>
        ) : null}

        {report.data && total === 0 ? (
          <div className="border-t border-line pt-5">
            <h1 className="text-md font-semibold">No ratings in these days</h1>
            <p className="mt-1 text-ink-2">
              Every printed bill has a QR that asks &ldquo;How was it?&rdquo;, and so does the bill
              sent on WhatsApp. Point it out to a few customers to get started. You can switch it
              off per outlet in My outlets.
            </p>
          </div>
        ) : null}

        {report.data && total > 0 ? (
          <>
            <section
              aria-label="Average rating"
              className="grid items-center gap-5 border-y border-line py-5 sm:grid-cols-[auto_1fr] sm:gap-10"
            >
              <div>
                <p className="num font-display text-[56px] leading-none font-semibold">
                  {average.toFixed(1)}
                </p>
                <p className="num mt-1 text-sm text-ink-2">
                  {total} {total === 1 ? 'rating' : 'ratings'} from {report.data.bills} bills
                </p>
              </div>
              <ul className="flex flex-col gap-1.5">
                {[5, 4, 3, 2, 1].map((stars) => {
                  const n = counts[stars - 1] ?? 0;
                  return (
                    <li key={stars} className="flex items-center gap-3 text-sm">
                      <span className="num w-12 text-ink-2">
                        {stars} {stars === 1 ? 'star' : 'stars'}
                      </span>
                      <span className="h-2.5 flex-1 rounded-full bg-sunken">
                        <span
                          className="block h-full rounded-full bg-accent"
                          style={{ width: `${String((n / most) * 100)}%` }}
                        />
                      </span>
                      <span className="num w-8 text-right">{n}</span>
                    </li>
                  );
                })}
              </ul>
            </section>

            <section aria-label="Ratings" className="flex flex-col gap-2">
              <Segmented
                label="Show"
                value={show}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'low', label: '3 stars or less' },
                  { value: 'comments', label: 'With comments' },
                ]}
                onChange={setShow}
              />
              {latest.length === 0 ? <p className="py-6 text-ink-2">None like that.</p> : null}
              <ul>
                {latest.map((f) => (
                  <li
                    key={f.orderId}
                    className="flex items-start gap-3 border-b border-line py-3 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <Stars rating={f.rating} />
                        <span className="text-sm text-ink-2">{when.format(new Date(f.at))}</span>
                      </div>
                      {f.comment ? <p className="mt-1 break-words">{f.comment}</p> : null}
                      <p className="num mt-1 text-sm text-ink-2">
                        {f.outlet} · {f.billNumber} · {formatINR(f.totalPaise)}
                      </p>
                    </div>
                    {f.customerPhone ? (
                      <a
                        href={`https://wa.me/91${f.customerPhone}`}
                        target="_blank"
                        rel="noreferrer"
                        aria-label={`Message the customer of ${f.billNumber} on WhatsApp`}
                        className="grid size-12 shrink-0 place-items-center rounded-md text-ink-2 active:bg-sunken"
                      >
                        <Icon icon={MessageCircle} size={20} />
                      </a>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </main>
    </div>
  );
}
