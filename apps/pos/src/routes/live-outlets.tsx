import {
  fetchActivity,
  fetchClosingTracker,
  fetchLiveOrders,
  fetchOutletStatus,
  getMe,
  listAwaitingApproval,
  listManagedOutlets,
  listSoldOut,
  setOutletLock,
  setOutletOverride,
  watchBills,
  type Activity,
  type ClosingDay,
  type OutletNow,
} from '@repo/db';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Icon,
  Input,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@repo/ui';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, Lock, LockOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ApprovalButtons } from '../inventory/Approval.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { ago } from '../lib/time.ts';
import { formatQty } from '../lib/units.ts';

const TABS = ['status', 'orders', 'soldout', 'closing', 'approvals', 'activity'] as const;
type Tab = (typeof TABS)[number];

// Live outlets: every outlet now, running orders, sold out items, closing checks, stock orders
// waiting for approval, and who did what. Owners and managers (managers see their outlets).
export const Route = createFileRoute('/live-outlets')({
  validateSearch: (search: Record<string, unknown>): { tab?: Tab } =>
    TABS.includes(search.tab as Tab) ? { tab: search.tab as Tab } : {},
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: LiveOutlets,
});

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const at = (iso: string) => time.format(new Date(iso));

/** Minutes past midnight in India. */
function istMinutes(iso: string): number {
  const [h, m] = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: 'Asia/Kolkata',
  })
    .format(new Date(iso))
    .split(':')
    .map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}
const clockMinutes = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
};
const clockLabel = (hhmm: string) => {
  const mins = clockMinutes(hhmm);
  const d = new Date(Date.UTC(2000, 0, 1, Math.floor(mins / 60), mins % 60));
  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'UTC',
  }).format(d);
};
const problem = (e: unknown) =>
  e instanceof Error ? e.message : 'Couldn’t save. Check your connection.';

function OutletState({ o }: { o: OutletNow }) {
  if (o.lockedAt)
    return (
      <StatusPill tone="danger" className="!h-7">
        Locked
      </StatusPill>
    );
  if (o.openDrawers > 0 && o.openedAt) {
    const late = o.opensAt !== null ? istMinutes(o.openedAt) - clockMinutes(o.opensAt) : 0;
    return (
      <StatusPill tone="success" className="!h-7">
        Open since {at(o.openedAt)}
        {late > 0 ? `, ${String(late)} min late` : ''}
      </StatusPill>
    );
  }
  if (o.closedAt)
    return (
      <StatusPill tone="neutral" className="!h-7">
        Closed at {at(o.closedAt)}
      </StatusPill>
    );
  const due = o.opensAt !== null && istMinutes(new Date().toISOString()) > clockMinutes(o.opensAt);
  return (
    <StatusPill tone={due ? 'warning' : 'neutral'} className="!h-7">
      {due && o.opensAt ? `Not open yet (opens ${clockLabel(o.opensAt)})` : 'Not open yet'}
    </StatusPill>
  );
}

function LockDialog({
  outlet,
  onClose,
  onDone,
}: {
  outlet: OutletNow | undefined;
  onClose: () => void;
  onDone: () => void;
}) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const locking = outlet?.lockedAt === null;
  const save = async () => {
    if (!outlet) return;
    setBusy(true);
    try {
      await setOutletLock(db, { outletId: outlet.id, locked: locking, note: note.trim() });
      toast({
        title: locking ? `${outlet.name} locked` : `${outlet.name} unlocked`,
        tone: 'success',
      });
      setNote('');
      onDone();
    } catch (e) {
      toast({ title: problem(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open={outlet !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {outlet ? (
        <DialogContent
          title={locking ? `Lock ${outlet.name}?` : `Unlock ${outlet.name}?`}
          description={
            locking
              ? 'Billing stops on every counter there within a few minutes, and they show your note. Bills already made still sync.'
              : 'Counters there can bill again within a few minutes.'
          }
          footer={
            <Button variant="accent" size="lg" busy={busy} onClick={() => void save()}>
              {locking ? 'Lock outlet' : 'Unlock outlet'}
            </Button>
          }
        >
          {locking ? (
            <Input
              label="Note for the staff (optional)"
              placeholder="e.g. Closed today for the water leak"
              maxLength={200}
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
              }}
            />
          ) : null}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

function StatusTab({
  outlets,
  isOwner,
  awaiting,
  onTab,
  onChanged,
}: {
  outlets: OutletNow[];
  isOwner: boolean;
  awaiting: number;
  onTab: (tab: Tab) => void;
  onChanged: () => void;
}) {
  const [lockFor, setLockFor] = useState<OutletNow>();
  return (
    <div className="flex flex-col gap-4">
      {awaiting > 0 ? (
        <button
          type="button"
          onClick={() => {
            onTab('approvals');
          }}
          className="flex min-h-12 items-center justify-between gap-3 rounded-md bg-warning-soft px-4 py-2 text-left text-warning"
        >
          <span className="font-medium">
            {awaiting} stock {awaiting === 1 ? 'order is' : 'orders are'} waiting for approval
          </span>
          <span className="text-sm underline underline-offset-4">See them</span>
        </button>
      ) : null}
      {outlets.length === 0 ? <p className="py-6 text-ink-2">No outlets to show.</p> : null}
      <ul className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
        {outlets.map((o) => (
          <li
            key={o.id}
            aria-label={o.name}
            className={cx(
              'flex flex-col gap-4 rounded-lg border bg-surface p-5',
              o.lockedAt ? 'border-danger' : 'border-line',
            )}
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-semibold">{o.name}</h2>
                <p className="text-sm text-ink-2">
                  {dayFmt.format(new Date(`${o.day}T00:00:00Z`))}
                  {o.opensAt && o.closesAt
                    ? ` · ${clockLabel(o.opensAt)} to ${clockLabel(o.closesAt)}`
                    : ''}
                </p>
              </div>
              <OutletState o={o} />
            </div>
            {o.lockedAt ? (
              <p className="text-sm text-danger">
                Locked {ago(o.lockedAt)}
                {o.lockedBy ? ` by ${o.lockedBy}` : ''}
                {o.lockNote ? `: ${o.lockNote}` : ''}
              </p>
            ) : null}
            <dl className="grid grid-cols-3 gap-x-4 gap-y-3">
              <div>
                <dt className="text-sm text-ink-2">Sales</dt>
                <dd className="num font-display text-xl font-semibold">
                  {formatINR(o.salesPaise)}
                </dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Bills</dt>
                <dd className="num text-lg font-medium">{o.bills}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Last bill</dt>
                <dd className="text-lg font-medium">{o.lastBillAt ? ago(o.lastBillAt) : '—'}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Running orders</dt>
                <dd className="num text-lg font-medium">{o.running}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">In the kitchen</dt>
                <dd className="num text-lg font-medium">{o.inKitchen}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Sold out</dt>
                <dd>
                  <button
                    type="button"
                    className={cx(
                      'num text-lg font-medium',
                      o.soldOut > 0 && 'text-warning underline underline-offset-4',
                    )}
                    onClick={() => {
                      onTab('soldout');
                    }}
                  >
                    {o.soldOut} {o.soldOut === 1 ? 'item' : 'items'}
                  </button>
                </dd>
              </div>
            </dl>
            {isOwner ? (
              <div className="flex justify-end border-t border-line pt-3">
                <Button
                  variant={o.lockedAt ? 'accent' : 'secondary'}
                  onClick={() => {
                    setLockFor(o);
                  }}
                >
                  <Icon icon={o.lockedAt ? LockOpen : Lock} size={18} />
                  {o.lockedAt ? 'Unlock outlet' : 'Lock outlet'}
                </Button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <LockDialog
        outlet={lockFor}
        onClose={() => {
          setLockFor(undefined);
        }}
        onDone={() => {
          setLockFor(undefined);
          onChanged();
        }}
      />
    </div>
  );
}

const TYPE: Record<string, string> = {
  takeaway: 'Takeaway',
  counter: 'Counter',
  dine_in: 'Dine-in',
  delivery: 'Delivery',
};
const KITCHEN = {
  new: { label: 'New in kitchen', tone: 'warning' },
  preparing: { label: 'Preparing', tone: 'accent' },
  ready: { label: 'Ready', tone: 'success' },
  served: { label: 'Served', tone: 'neutral' },
} as const;

function OrdersTab({ orgId }: { orgId: string }) {
  const live = useQuery({
    queryKey: ['live-orders', orgId],
    queryFn: () => fetchLiveOrders(db, orgId),
    refetchInterval: 30_000,
  });
  const running = live.data?.running ?? [];
  const recent = live.data?.recent ?? [];
  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-label="Running orders" className="flex flex-col gap-3">
        <h2 className="font-semibold">
          Running orders <span className="num text-ink-2">({running.length})</span>
        </h2>
        {running.length === 0 ? <p className="text-ink-2">No running orders right now.</p> : null}
        <ul className="grid gap-3 xl:grid-cols-2">
          {running.map((r) => (
            <li
              key={r.id}
              className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {r.table ? `Table ${r.table}` : (TYPE[r.orderType] ?? r.orderType)}
                  {r.customerName ? ` · ${r.customerName}` : ''}
                </span>
                {r.scheduledFor ? (
                  <StatusPill tone="neutral" className="!h-6">
                    Advance, {at(r.scheduledFor)}
                  </StatusPill>
                ) : r.kitchen ? (
                  <StatusPill tone={KITCHEN[r.kitchen].tone} className="!h-6">
                    {KITCHEN[r.kitchen].label}
                  </StatusPill>
                ) : (
                  <StatusPill tone="neutral" className="!h-6">
                    Not sent to kitchen
                  </StatusPill>
                )}
              </div>
              <p className="text-sm text-ink-2">
                {r.outletName} · {r.openedBy ?? 'Counter'} · {ago(r.openedAt)}
              </p>
              <p className="num text-sm">
                {r.lines
                  .map(
                    (l) =>
                      `${String(l.qty)} × ${l.name}${l.variantName ? ` (${l.variantName})` : ''}`,
                  )
                  .join(', ') || 'No items yet'}
              </p>
            </li>
          ))}
        </ul>
      </section>
      <section aria-label="Latest bills" className="flex flex-col gap-3">
        <h2 className="font-semibold">Latest bills</h2>
        {recent.length === 0 ? <p className="text-ink-2">No bills in the last two days.</p> : null}
        <ol className="divide-y divide-line rounded-lg border border-line bg-surface">
          {recent.map((b) => (
            <li key={b.id} className="flex items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="num font-medium">
                  {b.billNumber}{' '}
                  {b.status === 'void' ? (
                    <StatusPill tone="danger" className="!h-5">
                      Void
                    </StatusPill>
                  ) : null}
                </p>
                <p className="text-sm text-ink-2">
                  {b.outletName} · {at(b.createdAt)}
                  {b.billedBy ? ` · ${b.billedBy}` : ''}
                </p>
                {b.items ? <p className="truncate text-sm">{b.items}</p> : null}
              </div>
              <span
                className={cx('num shrink-0 font-medium', b.status === 'void' && 'line-through')}
              >
                {formatINR(b.totalPaise)}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}

function SoldOutTab({ orgId, onChanged }: { orgId: string; onChanged: () => void }) {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['sold-out', orgId],
    queryFn: () => listSoldOut(db, orgId),
  });
  const [busy, setBusy] = useState<string>();
  const rows = list.data ?? [];
  const outlets = [...new Set(rows.map((r) => r.outletName))];
  return (
    <div className="flex flex-col gap-6">
      <p className="text-ink-2">
        Items the counters marked sold out. They stay off the menu at that outlet until someone puts
        them back.
      </p>
      {rows.length === 0 && list.isSuccess ? (
        <p className="text-ink-2">Nothing is sold out at any outlet.</p>
      ) : null}
      {outlets.map((name) => (
        <section key={name} aria-label={`Sold out at ${name}`} className="flex flex-col gap-2">
          <h2 className="font-semibold">{name}</h2>
          <ul className="divide-y divide-line rounded-lg border border-line bg-surface">
            {rows
              .filter((r) => r.outletName === name)
              .map((r) => {
                const key = `${r.outletId}:${r.itemId}:${r.variantId ?? ''}`;
                return (
                  <li key={key} className="flex items-center justify-between gap-3 px-4 py-2">
                    <span>
                      <span className="font-medium">{r.name}</span>
                      <span className="block text-sm text-ink-2">Sold out {ago(r.since)}</span>
                    </span>
                    <Button
                      variant="secondary"
                      busy={busy === key}
                      onClick={() => {
                        setBusy(key);
                        void setOutletOverride(db, {
                          orgId,
                          outletId: r.outletId,
                          itemId: r.itemId,
                          variantId: r.variantId,
                          pricePaise: r.pricePaise,
                          isAvailable: true,
                        })
                          .then(() => {
                            toast({ title: `${r.name} is back on at ${name}`, tone: 'success' });
                            void queryClient.invalidateQueries({ queryKey: ['sold-out'] });
                            onChanged();
                          })
                          .catch((e: unknown) => {
                            toast({ title: problem(e), tone: 'danger' });
                          })
                          .finally(() => {
                            setBusy(undefined);
                          });
                      }}
                    >
                      Back in stock
                    </Button>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function closingState(d: ClosingDay): { label: string; tone: 'success' | 'warning' | 'neutral' } {
  if (d.drawers === 0) return { label: 'No drawer', tone: 'neutral' };
  if (d.drawersClosed < d.drawers) return { label: 'Not closed', tone: 'warning' };
  if (d.cups > 0 && d.cupsCounted < d.cups) return { label: 'Cups not counted', tone: 'warning' };
  return { label: 'Closed', tone: 'success' };
}

function ClosingTab({ orgId }: { orgId: string }) {
  const tracker = useQuery({
    queryKey: ['closing-tracker', orgId],
    queryFn: () => fetchClosingTracker(db, orgId, 7),
  });
  const rows = tracker.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">
        The last seven business days: drawers closed and cash counted, cups counted at closing, and
        stock counts.
      </p>
      <Table aria-label="Closing checks">
        <THead>
          <Tr>
            <Th>Day</Th>
            <Th>Outlet</Th>
            <Th>Closing</Th>
            <Th>Drawers closed</Th>
            <Th numeric>Cash short or over</Th>
            <Th>Cups counted</Th>
            <Th numeric>Stock counts</Th>
          </Tr>
        </THead>
        <TBody>
          {rows.map((d) => {
            const state = closingState(d);
            return (
              <Tr key={`${d.day}:${d.outletId}`}>
                <Td className="whitespace-nowrap">
                  {dayFmt.format(new Date(`${d.day}T00:00:00Z`))}
                </Td>
                <Td>{d.outletName}</Td>
                <Td>
                  <StatusPill tone={state.tone} className="!h-6">
                    {state.label}
                  </StatusPill>
                </Td>
                <Td className="num text-ink-2">
                  {d.drawers === 0
                    ? '—'
                    : `${String(d.drawersClosed)} of ${String(d.drawers)}${d.lastClosedAt ? `, ${at(d.lastClosedAt)}` : ''}`}
                </Td>
                <Td
                  numeric
                  className={cx(d.cashDiffPaise !== null && d.cashDiffPaise < 0 && 'text-danger')}
                >
                  {d.cashDiffPaise === null
                    ? '—'
                    : d.cashDiffPaise === 0
                      ? 'Matched'
                      : `${formatINR(Math.abs(d.cashDiffPaise))} ${d.cashDiffPaise < 0 ? 'short' : 'over'}`}
                </Td>
                <Td className="num text-ink-2">
                  {d.cups === 0 ? '—' : `${String(d.cupsCounted)} of ${String(d.cups)}`}
                </Td>
                <Td numeric>{d.stockCounts > 0 ? d.stockCounts : '—'}</Td>
              </Tr>
            );
          })}
        </TBody>
      </Table>
    </div>
  );
}

function ApprovalsTab({
  orgId,
  isOwner,
  onChanged,
}: {
  orgId: string;
  isOwner: boolean;
  onChanged: () => void;
}) {
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: ['awaiting-approval', orgId],
    queryFn: () => listAwaitingApproval(db, orgId),
  });
  const rows = list.data ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">
        Stock orders placed by managers and staff wait here for the owner. The store can&rsquo;t
        send them, and a vendor&rsquo;s delivery can&rsquo;t be taken in, until they are approved.
        The owner&rsquo;s own orders need no approval.
      </p>
      {rows.length === 0 && list.isSuccess ? (
        <p className="text-ink-2">Nothing is waiting for approval.</p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {rows.map((o) => (
          <li
            key={o.id}
            aria-label={`Order ${String(o.number)}`}
            className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-4"
          >
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="num font-semibold">Order {o.number}</span>
              <span>
                {o.outletName}, from {o.from}
              </span>
              <span className="text-sm text-ink-2">
                {o.placedBy}, {ago(o.createdAt)}
              </span>
            </div>
            <p className="num text-ink-2">
              {o.lines.map((l) => `${l.name} ${formatQty(l.qty, l.unit)}`).join(' · ')}
            </p>
            {o.note ? <p className="text-sm">{o.note}</p> : null}
            <div className="flex flex-wrap gap-2">
              <ApprovalButtons
                order={o}
                isOwner={isOwner}
                onDone={() => {
                  void queryClient.invalidateQueries({ queryKey: ['awaiting-approval'] });
                  void queryClient.invalidateQueries({ queryKey: ['stock-orders'] });
                  onChanged();
                }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

const money = (v: unknown) => (typeof v === 'number' ? formatINR(v) : '');
const text = (v: unknown) => (typeof v === 'string' ? v : '');

/** What happened, in words. */
function describe(a: Activity): string {
  const d = a.details ?? {};
  switch (a.action) {
    case 'drawer.open':
      return `Opened the drawer with ${money(d.cashPaise)}`;
    case 'drawer.close': {
      const diff = typeof d.diffPaise === 'number' ? d.diffPaise : null;
      return diff === null || diff === 0
        ? 'Closed the drawer, cash matched'
        : `Closed the drawer, ${formatINR(Math.abs(diff))} ${diff < 0 ? 'short' : 'over'}`;
    }
    case 'order.void':
      return `Voided bill ${text(d.billNumber)} ${money(d.totalPaise)}${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'order.discount':
      return `Gave a discount on ${text(d.billNumber) || 'a bill'}${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'order.payment_change':
      return `Changed how ${text(d.billNumber) || 'a bill'} was paid`;
    case 'order.cancel_running':
      return `Cancelled a running order${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'order.due_without_customer':
      return 'Put a bill on due without a customer';
    case 'order.advance_refund':
      return 'Refunded an advance';
    case 'order.advance_mismatch':
      return 'An advance didn’t match its order';
    case 'kot.edit':
      return `Took items off a KOT${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'kot.cancel':
      return `Cancelled a KOT${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'outlet.lock':
      return `Locked the outlet${d.note ? `: ${text(d.note)}` : ''}`;
    case 'outlet.unlock':
      return 'Unlocked the outlet';
    case 'stock_order.approve':
      return `Approved stock order ${typeof d.number === 'number' ? String(d.number) : ''}`;
    case 'stock_order.reject':
      return `Turned down stock order ${typeof d.number === 'number' ? String(d.number) : ''}${d.reason ? `: ${text(d.reason)}` : ''}`;
    case 'reward.redeemed':
      return 'Gave a loyalty reward';
    case 'reward.given_back':
      return 'Gave a loyalty reward back';
    case 'stamp.added':
      return 'Added a loyalty stamp';
    case 'stamp.rejected':
      return 'Turned down a loyalty stamp';
    case 'card.linked':
      return 'Linked a loyalty card';
    case 'display.paired':
      return 'Paired a stamp QR screen';
    case 'counter.cup_work':
      return 'Marked cups wasted';
    default:
      return a.action.replace(/[._]/g, ' ');
  }
}

function ActivityTab({ orgId }: { orgId: string }) {
  const log = useInfiniteQuery({
    queryKey: ['activity', orgId],
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) =>
      fetchActivity(db, { orgId, ...(pageParam ? { before: pageParam } : {}) }),
    getNextPageParam: (last) => (last.length < 60 ? undefined : last.at(-1)?.at),
  });
  const rows = log.data?.pages.flat() ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-2">
        Who did what, newest first: drawers opened and closed, voids, discounts, KOT changes,
        loyalty, locks and approvals.
      </p>
      {rows.length === 0 && log.isSuccess ? <p className="text-ink-2">Nothing yet.</p> : null}
      <ol className="divide-y divide-line rounded-lg border border-line bg-surface">
        {rows.map((a, i) => (
          <li
            key={`${a.at}:${String(i)}`}
            className="grid gap-x-4 gap-y-0.5 px-4 py-3 sm:grid-cols-[9rem_minmax(0,1fr)_auto]"
          >
            <span className="num text-sm text-ink-2">
              {new Intl.DateTimeFormat('en-IN', {
                day: 'numeric',
                month: 'short',
                hour: 'numeric',
                minute: '2-digit',
                timeZone: 'Asia/Kolkata',
              }).format(new Date(a.at))}
            </span>
            <span>
              <span className="font-medium">{a.who ?? 'Someone'}</span> {describe(a)}
            </span>
            <span className="text-sm text-ink-2">{a.outletName ?? ''}</span>
          </li>
        ))}
      </ol>
      {log.hasNextPage ? (
        <Button
          variant="secondary"
          className="self-start"
          busy={log.isFetchingNextPage}
          onClick={() => void log.fetchNextPage()}
        >
          Show older
        </Button>
      ) : null}
    </div>
  );
}

function LiveOutlets() {
  const queryClient = useQueryClient();
  const navigate = useNavigate({ from: '/live-outlets' });
  const { tab = 'status' } = Route.useSearch();
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const orgId = outlets.data?.[0]?.orgId ?? '';
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const isOwner = me.data?.role === 'owner';
  const status = useQuery({
    queryKey: ['outlet-status', orgId],
    enabled: orgId !== '',
    queryFn: () => fetchOutletStatus(db, orgId),
    refetchInterval: 60_000,
  });
  const refresh = () => {
    for (const key of ['outlet-status', 'live-orders', 'sold-out', 'awaiting-approval', 'activity'])
      void queryClient.invalidateQueries({ queryKey: [key] });
  };
  // A bill saved or voided anywhere: look again.
  useEffect(() => {
    if (orgId === '') return;
    return watchBills(db, orgId, () => {
      void queryClient.invalidateQueries({ queryKey: ['outlet-status'] });
      void queryClient.invalidateQueries({ queryKey: ['live-orders'] });
    });
  }, [orgId, queryClient]);

  const setTab = (next: Tab) => {
    void navigate({ search: { tab: next }, replace: true });
  };
  const awaiting = status.data?.awaitingApproval ?? 0;
  const soldOut = (status.data?.outlets ?? []).reduce((s, o) => s + o.soldOut, 0);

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
        <span className="ml-2 font-display text-lg font-semibold">Live outlets</span>
        <span className="ml-auto pr-2">
          {status.isError ? (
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
      <main className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 lg:px-8">
        {orgId === '' ? null : (
          <Tabs
            value={tab}
            onValueChange={(v) => {
              setTab(v as Tab);
            }}
            className="flex flex-col gap-5"
          >
            <div className="overflow-x-auto">
              <TabsList>
                <TabsTrigger value="status">Status</TabsTrigger>
                <TabsTrigger value="orders">Live orders</TabsTrigger>
                <TabsTrigger value="soldout">
                  Sold out{soldOut > 0 ? ` (${String(soldOut)})` : ''}
                </TabsTrigger>
                <TabsTrigger value="closing">Closing</TabsTrigger>
                <TabsTrigger value="approvals">
                  Approvals{awaiting > 0 ? ` (${String(awaiting)})` : ''}
                </TabsTrigger>
                <TabsTrigger value="activity">Activity</TabsTrigger>
              </TabsList>
            </div>
            <TabsContent value="status">
              <StatusTab
                outlets={status.data?.outlets ?? []}
                isOwner={isOwner}
                awaiting={awaiting}
                onTab={setTab}
                onChanged={refresh}
              />
            </TabsContent>
            <TabsContent value="orders">
              <OrdersTab orgId={orgId} />
            </TabsContent>
            <TabsContent value="soldout">
              <SoldOutTab orgId={orgId} onChanged={refresh} />
            </TabsContent>
            <TabsContent value="closing">
              <ClosingTab orgId={orgId} />
            </TabsContent>
            <TabsContent value="approvals">
              <ApprovalsTab orgId={orgId} isOwner={isOwner} onChanged={refresh} />
            </TabsContent>
            <TabsContent value="activity">
              <ActivityTab orgId={orgId} />
            </TabsContent>
          </Tabs>
        )}
      </main>
    </div>
  );
}
