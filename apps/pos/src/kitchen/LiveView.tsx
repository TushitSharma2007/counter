import { setKotStatus, type DeviceAuth, type LiveKot, type LiveOrder } from '@repo/db';
import { minutesSince, nextKitchenStatus, type KitchenStatus } from '@repo/pos-core';
import { Button, cx, Icon, Segmented, StatusPill, toast } from '@repo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { BookOpen, Printer, Undo2, type LucideIcon } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';
import { useNow } from '../lib/now.ts';
import { ORDER_TYPE_LABEL } from './labels.ts';
import { outletLiveKey, useOutletLive, useOutletSops } from './live.ts';
import { SopSheet } from './SopSheet.tsx';

type Tab = 'kitchen' | 'ready' | 'done';
type Kind = 'all' | 'dine_in' | 'pickup' | 'delivery';

const KINDS: { value: Kind; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'dine_in', label: 'Dine-in' },
  { value: 'pickup', label: 'Pick up' },
  { value: 'delivery', label: 'Delivery' },
];

const STATUS_TEXT: Record<KitchenStatus, string> = {
  new: 'New',
  preparing: 'Preparing',
  ready: 'Ready',
  served: 'Done',
};

const BACK: Record<KitchenStatus, KitchenStatus | null> = {
  new: null,
  preparing: 'new',
  ready: 'preparing',
  served: 'ready',
};

/** A cancelled ticket stays on the board this long, so the kitchen sees it and stops. */
const CANCELLED_SHOWN_MS = 15 * 60_000;

interface Ticket {
  kot: LiveKot;
  order: LiveOrder;
}

function matchesKind(order: LiveOrder, kind: Kind): boolean {
  if (kind === 'all') return true;
  if (kind === 'pickup') return order.orderType === 'counter' || order.orderType === 'takeaway';
  return order.orderType === kind;
}

function tabOf(kot: LiveKot): Tab {
  if (kot.cancelled) return 'kitchen';
  if (kot.kitchenStatus === 'ready') return 'ready';
  if (kot.kitchenStatus === 'served') return 'done';
  return 'kitchen';
}

export interface LiveViewProps {
  outletId: string;
  outletName: string;
  /** A counter tablet or a personal phone reads with its device key; otherwise the sign-in. */
  device?: DeviceAuth;
  /** Buttons on the right of the bar: Billing, Lock, My outlets. */
  actions: { label: string; icon: LucideIcon; onClick: () => void }[];
  /** Prints a ticket again on this device's printer. */
  onPrint?: (ticket: Ticket) => void;
  banner?: ReactNode;
}

/**
 * The live kitchen view: every KOT at the outlet the moment a counter sends it, with timers, moved
 * along by the kitchen (new → preparing → ready → served/handed over). Dark, big and glanceable.
 */
export function LiveView({
  outletId,
  outletName,
  device,
  actions,
  onPrint,
  banner,
}: LiveViewProps) {
  const live = useOutletLive(outletId, device);
  const online = useOnline();
  const queryClient = useQueryClient();
  const now = useNow();
  const [tab, setTab] = useState<Tab>('kitchen');
  const [kind, setKind] = useState<Kind>('all');
  const [busy, setBusy] = useState<string>();
  const sops = useOutletSops(outletId, device);
  const sopItems = useMemo(
    () => new Set((sops.data ?? []).flatMap((s) => (s.itemId ? [s.itemId] : []))),
    [sops.data],
  );
  // The How to make sheet: open at one item (from a ticket) or at the list (null).
  const [howTo, setHowTo] = useState<{ focus: string | null }>();

  const tickets = useMemo(() => {
    const all: Ticket[] = [];
    for (const order of live.data ?? []) {
      for (const kot of order.kots) {
        if (kot.cancelled) {
          const at = kot.changes.at(-1)?.at ?? kot.createdAt;
          if (now - Date.parse(at) > CANCELLED_SHOWN_MS) continue;
        }
        all.push({ kot, order });
      }
    }
    return all.sort((a, b) => a.kot.createdAt.localeCompare(b.kot.createdAt));
  }, [live.data, now]);

  const byKind = tickets.filter((t) => matchesKind(t.order, kind));
  const count = (t: Tab) => byKind.filter((x) => tabOf(x.kot) === t).length;
  const shown = byKind.filter((t) => tabOf(t.kot) === tab);
  // Done: newest first; in the kitchen: oldest first (that's the next one to make).
  if (tab === 'done') shown.reverse();

  const move = async (ticket: Ticket, status: KitchenStatus) => {
    setBusy(ticket.kot.id);
    const key = outletLiveKey(outletId);
    const before = queryClient.getQueryData<LiveOrder[]>(key);
    queryClient.setQueryData<LiveOrder[]>(key, (orders) =>
      orders?.map((o) => ({
        ...o,
        kots: o.kots.map((k) => (k.id === ticket.kot.id ? { ...k, kitchenStatus: status } : k)),
      })),
    );
    try {
      await setKotStatus(db, ticket.kot.id, status, device);
    } catch {
      queryClient.setQueryData(key, before);
      toast({
        title: 'Couldn’t update the ticket',
        description: online ? 'Try again.' : 'This screen is offline.',
        tone: 'danger',
      });
    } finally {
      setBusy(undefined);
      void queryClient.invalidateQueries({ queryKey: key });
    }
  };

  return (
    <div data-theme="dark" className="flex h-dvh flex-col overflow-hidden bg-canvas text-ink">
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2 md:h-16 md:flex-nowrap md:py-0">
        <div className="flex min-w-0 items-baseline gap-2 pr-1">
          <h1 className="font-display text-lg font-semibold">Kitchen</h1>
          <span className="truncate text-sm text-ink-2">{outletName}</span>
        </div>
        <Segmented
          label="Show"
          value={tab}
          onChange={setTab}
          className="order-last w-full md:order-none md:ml-4 md:w-auto"
          options={[
            { value: 'kitchen', label: `In kitchen ${String(count('kitchen'))}` },
            { value: 'ready', label: `Ready ${String(count('ready'))}` },
            { value: 'done', label: 'Done' },
          ]}
        />
        <div className="ml-auto flex items-center gap-1.5">
          {(sops.data ?? []).length > 0 ? (
            <button
              type="button"
              onClick={() => {
                setHowTo({ focus: null });
              }}
              className="flex h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 active:bg-sunken"
            >
              <Icon icon={BookOpen} size={18} />
              <span className="hidden sm:inline">How to make</span>
            </button>
          ) : null}
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={a.onClick}
              className="flex h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 active:bg-sunken"
            >
              <Icon icon={a.icon} size={18} />
              <span className="hidden sm:inline">{a.label}</span>
            </button>
          ))}
        </div>
      </header>
      {banner}
      {!online || live.isError ? (
        <p className="shrink-0 bg-warning-soft px-4 py-1.5 text-sm text-warning">
          {online
            ? 'Can’t reach the server. Showing the last tickets this screen saw.'
            : 'Offline. New tickets will show up when the internet is back.'}
        </p>
      ) : null}

      <div className="flex shrink-0 items-center gap-2 overflow-x-auto px-3 py-2">
        <Segmented label="Order type" value={kind} onChange={setKind} options={KINDS} />
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
        {live.isPending && online ? (
          <p className="py-16 text-center text-ink-2">Loading tickets…</p>
        ) : shown.length === 0 ? (
          <p className="py-16 text-center text-ink-2">
            {tab === 'kitchen'
              ? 'Nothing to make right now. New KOTs show up here the moment a counter sends them.'
              : tab === 'ready'
                ? 'Nothing waiting to go out.'
                : 'Nothing finished in the last two hours.'}
          </p>
        ) : (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
            {shown.map((ticket) => (
              <TicketCard
                key={ticket.kot.id}
                ticket={ticket}
                now={now}
                busy={busy === ticket.kot.id}
                onMove={(status) => void move(ticket, status)}
                hasSop={(itemId) => sopItems.has(itemId)}
                onHowTo={(itemId) => {
                  setHowTo({ focus: itemId });
                }}
                {...(onPrint
                  ? {
                      onPrint: () => {
                        onPrint(ticket);
                      },
                    }
                  : {})}
              />
            ))}
          </ul>
        )}
      </main>
      <SopSheet
        sops={sops.data ?? []}
        open={howTo !== undefined}
        focus={howTo?.focus ?? null}
        onOpenChange={(open) => {
          if (!open) setHowTo(undefined);
        }}
      />
    </div>
  );
}

function TicketCard({
  ticket,
  now,
  busy,
  onMove,
  onPrint,
  hasSop,
  onHowTo,
}: {
  ticket: Ticket;
  now: number;
  busy: boolean;
  onMove: (status: KitchenStatus) => void;
  onPrint?: () => void;
  hasSop: (itemId: string) => boolean;
  onHowTo: (itemId: string) => void;
}) {
  const { kot, order } = ticket;
  const mins = minutesSince(kot.createdAt, now);
  const next = kot.cancelled ? null : nextKitchenStatus(kot.kitchenStatus, order.orderType);
  const back = kot.cancelled ? null : BACK[kot.kitchenStatus];
  const active =
    !kot.cancelled && (kot.kitchenStatus === 'new' || kot.kitchenStatus === 'preparing');
  const where = order.table ? `Table ${order.table}` : ORDER_TYPE_LABEL[order.orderType];
  const removed = kot.changes.flatMap((c) => c.removed.map((r) => ({ ...r, reason: c.reason })));

  return (
    <li
      aria-label={`KOT ${String(kot.seq)}, ${where}`}
      className={cx(
        'flex flex-col rounded-lg border bg-surface',
        kot.cancelled
          ? 'border-danger'
          : active && mins >= 20
            ? 'border-danger'
            : active && mins >= 10
              ? 'border-warning'
              : 'border-line-strong',
      )}
    >
      <div className="flex items-start justify-between gap-2 border-b border-line px-4 pt-3 pb-2">
        <div className="min-w-0">
          <p className="flex items-baseline gap-2">
            <span className="num font-display text-[28px] leading-none font-semibold">
              KOT {kot.seq}
            </span>
            <span className="text-sm text-ink-2">{kot.deviceCode}</span>
          </p>
          <p className="mt-1 truncate text-md font-semibold">{where}</p>
          {order.billNumber ? (
            <p className="truncate text-sm text-ink-2">Paid · {order.billNumber}</p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {kot.cancelled ? (
            <StatusPill tone="danger">Cancelled</StatusPill>
          ) : (
            <StatusPill
              tone={
                kot.kitchenStatus === 'ready' || kot.kitchenStatus === 'served'
                  ? 'success'
                  : kot.kitchenStatus === 'preparing'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {STATUS_TEXT[kot.kitchenStatus]}
            </StatusPill>
          )}
          <span
            className={cx(
              'num text-sm',
              active && mins >= 20
                ? 'font-semibold text-danger'
                : active && mins >= 10
                  ? 'font-semibold text-warning'
                  : 'text-ink-2',
            )}
          >
            {mins} min
          </span>
        </div>
      </div>

      <ul className="flex-1 px-4 py-2">
        {kot.items.map((item) => (
          <li key={item.key} className={cx('py-1', kot.cancelled && 'text-ink-2 line-through')}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-md font-semibold">
                <span className="num">{item.qty}</span> × {item.name}
              </p>
              {!kot.cancelled && hasSop(item.itemId) ? (
                <button
                  type="button"
                  aria-label={`How to make ${item.name}`}
                  onClick={() => {
                    onHowTo(item.itemId);
                  }}
                  className="-my-2.5 flex h-tap w-tap shrink-0 items-center justify-center rounded-md text-ink-2 active:bg-sunken"
                >
                  <Icon icon={BookOpen} size={18} />
                </button>
              ) : null}
            </div>
            {item.variant || item.modifiers.length > 0 ? (
              <p className="text-sm text-ink-2">
                {[item.variant?.name, ...item.modifiers.map((m) => m.name)]
                  .filter(Boolean)
                  .join(', ')}
              </p>
            ) : null}
            {item.note ? (
              <p className="text-sm font-semibold text-warning">Note: {item.note}</p>
            ) : null}
          </li>
        ))}
        {removed.length > 0 && !kot.cancelled ? (
          <li className="mt-1 border-t border-dashed border-line pt-1 text-sm text-danger">
            {removed.map((r, i) => (
              <p key={`${r.key}-${String(i)}`}>
                Taken off: <span className="num">{r.qty}</span> × {r.name} ({r.reason})
              </p>
            ))}
          </li>
        ) : null}
        {kot.cancelled ? (
          <li className="mt-1 text-sm font-semibold text-danger">
            Stop making this. {kot.changes.at(-1)?.reason}
          </li>
        ) : null}
      </ul>

      <div className="flex gap-2 px-4 pb-3">
        {back ? (
          <Button
            size="lg"
            className="px-3"
            aria-label={`Back to ${STATUS_TEXT[back].toLowerCase()}`}
            disabled={busy}
            onClick={() => {
              onMove(back);
            }}
          >
            <Icon icon={Undo2} size={18} />
          </Button>
        ) : null}
        {onPrint ? (
          <Button size="lg" className="px-3" aria-label="Print this KOT" onClick={onPrint}>
            <Icon icon={Printer} size={18} />
          </Button>
        ) : null}
        {next ? (
          <Button
            variant={next.status === 'served' ? 'secondary' : 'accent'}
            size="lg"
            className="flex-1"
            busy={busy}
            onClick={() => {
              onMove(next.status);
            }}
          >
            {next.label}
          </Button>
        ) : null}
      </div>
    </li>
  );
}
