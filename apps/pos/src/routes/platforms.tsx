import {
  fetchBillingContext,
  fetchPlatformReport,
  getMe,
  listManagedOutlets,
  removePlatformPayout,
  type PlatformPayout,
} from '@repo/db';
import { businessDate, CHANNEL_LABEL } from '@repo/pos-core';
import {
  Button,
  Dialog,
  DialogContent,
  formatINR,
  Icon,
  Segmented,
  Select,
  StatusPill,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, Plus, Settings2, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { LedgerRow } from '../components/Ledger.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { presetRange, RANGES, shiftDay, type RangeKey } from '../lib/range.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { PayoutDialog, type PayoutDraft } from '../platforms/PayoutDialog.tsx';
import { PlatformSheet } from '../platforms/PlatformSheet.tsx';

// What sold through Zomato and Swiggy, what they keep, and whether they paid what they owe.
export const Route = createFileRoute('/platforms')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: PlatformsPage,
});

type Preset = Exclude<RangeKey, 'custom'>;
const PRESETS = RANGES.filter(
  (r) => r.value === 'week' || r.value === 'month' || r.value === 'lastMonth',
) as { value: Preset; label: string }[];

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const day = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const days = (p: Pick<PlatformPayout, 'from' | 'to'>) =>
  p.from === p.to ? day(p.from) : `${day(p.from)} to ${day(p.to)}`;
const orders = (n: number) => `${String(n)} ${n === 1 ? 'order' : 'orders'}`;

/** What they really kept, to compare with the % that was set. */
function kept(p: PlatformPayout): string | null {
  if (p.salesPaise <= 0) return null;
  return `they kept ${(((p.salesPaise - p.receivedPaise) / p.salesPaise) * 100).toFixed(1)}%`;
}

function Verdict({ payout }: { payout: PlatformPayout }) {
  if (payout.orders === 0) return <StatusPill tone="warning">No orders billed</StatusPill>;
  if (payout.noRate > 0) return <StatusPill tone="neutral">% not set</StatusPill>;
  const diff = payout.receivedPaise - payout.expectedPaise;
  // Each order's share is worked out to the paisa, so a rupee either way is a match.
  if (Math.abs(diff) <= 100) return <StatusPill tone="success">Matches</StatusPill>;
  return (
    <StatusPill tone={diff < 0 ? 'danger' : 'warning'}>
      {formatINR(Math.abs(diff))} {diff < 0 ? 'short' : 'over'}
    </StatusPill>
  );
}

function PlatformsPage() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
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
  const [draft, setDraft] = useState<PayoutDraft>();
  const [removing, setRemoving] = useState<PlatformPayout>();
  const [setUp, setSetUp] = useState(false);
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour);
  const yesterday = shiftDay(today, -1);
  const range = presetRange(rangeKey, today);
  const orgId = first?.orgId;
  const report = useQuery({
    queryKey: ['platform-report', orgId, range.from, range.to, outletId],
    enabled: orgId !== undefined,
    queryFn: () =>
      fetchPlatformReport(db, { orgId: orgId ?? '', ...range, ...(outletId ? { outletId } : {}) }),
  });
  const r = report.data;
  const isOwner = me.data?.role === 'owner';
  const many = (outlets.data?.length ?? 0) > 1;
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['platform-report'] });
  };
  const nothing = r !== undefined && r.platforms.length + r.payouts.length + r.waiting.length === 0;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          aria-label="My outlets"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          <span className="hidden sm:inline">My outlets</span>
        </Link>
        <span className="truncate font-display text-lg font-semibold sm:ml-2">
          Zomato and Swiggy
        </span>
        {isOwner ? (
          <button
            type="button"
            onClick={() => {
              setSetUp(true);
            }}
            className="ml-auto flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={Settings2} size={18} />
            Set up
          </button>
        ) : null}
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-7 px-4 py-5 lg:max-w-5xl lg:px-8">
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

        {nothing ? (
          <div className="border-t border-line pt-5">
            <h1 className="text-md font-semibold">No Zomato or Swiggy orders yet</h1>
            <p className="mt-1 max-w-prose text-ink-2">
              {isOwner ? 'Switch them on under Set up.' : 'The owner switches them on here.'} Then
              at the counter: Delivery, pick Zomato or Swiggy, type their order ID and tap the
              items. The kitchen, stock and sales all count it, and this page checks what they pay
              you.
            </p>
            {isOwner ? (
              <Button
                variant="primary"
                size="lg"
                className="mt-4"
                onClick={() => {
                  setSetUp(true);
                }}
              >
                Set up Zomato and Swiggy
              </Button>
            ) : null}
          </div>
        ) : null}

        {r && r.waiting.length > 0 ? (
          <section aria-label="Still to be paid to you">
            <h2 className="text-md font-semibold">Still to be paid to you</h2>
            <ul className="mt-1">
              {r.waiting.map((w) => (
                <li
                  key={`${w.outletId}:${w.platform}`}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line py-3"
                >
                  <div className="min-w-0 flex-1 basis-40">
                    <p className="font-medium">
                      {CHANNEL_LABEL[w.platform]}
                      {many ? `, ${w.outlet}` : ''}
                    </p>
                    <p className="num text-sm text-ink-2">
                      {orders(w.orders)} since {day(w.since)}, {formatINR(w.salesPaise)} sold
                    </p>
                  </div>
                  {w.noRate > 0 ? (
                    <span className="text-sm text-ink-2">% not set</span>
                  ) : (
                    <span className="num font-display text-xl font-semibold">
                      {formatINR(w.expectedPaise)}
                    </span>
                  )}
                  <Button
                    onClick={() => {
                      setDraft({
                        outletId: w.outletId,
                        platform: w.platform,
                        from: w.since,
                        // Never settled the same day: today's later orders belong to the next one.
                        to: w.since > yesterday ? w.since : yesterday,
                      });
                    }}
                  >
                    <Icon icon={Plus} size={18} />
                    Add payout
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {r && r.platforms.length > 0 ? (
          <section aria-label="Sold in these days" className="grid gap-x-10 gap-y-6 sm:grid-cols-2">
            {r.platforms.map((p) => (
              <div key={p.platform}>
                <h2 className="text-md font-semibold">
                  {CHANNEL_LABEL[p.platform]}
                  <span className="num ml-2 text-sm font-normal text-ink-2">
                    {orders(p.orders)}
                  </span>
                </h2>
                <LedgerRow
                  label="Sold"
                  {...(p.discountPaise > 0
                    ? { detail: `After ${formatINR(p.discountPaise)} in offers` }
                    : {})}
                  paise={p.salesPaise}
                />
                {p.noRate > 0 ? (
                  <p className="border-b border-line py-2.5 text-sm text-ink-2">
                    {isOwner
                      ? 'Set what they keep to see your share.'
                      : 'The owner hasn’t set what they keep yet.'}
                  </p>
                ) : (
                  <>
                    <LedgerRow label="They keep" paise={p.feePaise} sign="−" />
                    <LedgerRow label="You get" paise={p.salesPaise - p.feePaise} strong />
                  </>
                )}
              </div>
            ))}
          </section>
        ) : null}

        {r && !nothing ? (
          <section aria-label="What they paid">
            <h2 className="text-md font-semibold">What they paid</h2>
            {r.payouts.length === 0 ? (
              <p className="mt-1 text-ink-2">
                No payouts in these days. Add each one from their settlement mail, and Counter
                checks it against the orders.
              </p>
            ) : null}
            <ul>
              {r.payouts.map((p) => (
                <li key={p.id} className="flex items-center gap-3 border-b border-line py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {CHANNEL_LABEL[p.platform]}, {days(p)}
                    </p>
                    <p className="num text-sm text-ink-2">
                      {[
                        many ? p.outlet : null,
                        orders(p.orders),
                        p.orders > 0 && p.noRate === 0 ? `${formatINR(p.expectedPaise)} due` : null,
                        kept(p),
                        p.reference,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="num text-md font-semibold">{formatINR(p.receivedPaise)}</span>
                    <Verdict payout={p} />
                  </div>
                  <Button
                    variant="ghost"
                    className="w-tap shrink-0 px-0 text-ink-2"
                    aria-label={`Remove the ${CHANNEL_LABEL[p.platform]} payout for ${days(p)}`}
                    onClick={() => {
                      setRemoving(p);
                    }}
                  >
                    <Icon icon={Trash2} size={18} />
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>

      <PayoutDialog
        draft={draft}
        outlets={outlets.data ?? []}
        today={today}
        onClose={() => {
          setDraft(undefined);
        }}
        onSaved={() => {
          setDraft(undefined);
          refresh();
        }}
      />
      <Dialog
        open={removing !== undefined}
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined);
        }}
      >
        {removing ? (
          <DialogContent
            title="Remove this payout?"
            description={`${CHANNEL_LABEL[removing.platform]}, ${days(removing)}: ${formatINR(removing.receivedPaise)}. Its orders go back to still to be paid.`}
            footer={
              <>
                <Button
                  variant="ghost"
                  onClick={() => {
                    setRemoving(undefined);
                  }}
                >
                  Keep it
                </Button>
                <Button
                  variant="danger"
                  onClick={() => {
                    const id = removing.id;
                    setRemoving(undefined);
                    removePlatformPayout(db, id).then(refresh, () => {
                      toast({ title: 'Couldn’t remove it', tone: 'danger' });
                    });
                  }}
                >
                  Remove
                </Button>
              </>
            }
          />
        ) : null}
      </Dialog>
      {isOwner ? (
        <PlatformSheet
          open={setUp}
          outlets={outlets.data ?? []}
          onClose={() => {
            setSetUp(false);
          }}
        />
      ) : null}
    </div>
  );
}
