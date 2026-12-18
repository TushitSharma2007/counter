import {
  cancelStockOrder,
  createStore,
  fetchCounterStock,
  fetchStoreRunningLow,
  sendStockOrder,
  type ManagedOutlet,
  type StockLevel,
  type StockOrder,
} from '@repo/db';
import { Button, Dialog, DialogContent, Icon, Input, StatusPill, toast } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { MessageCircle, TriangleAlert, Warehouse } from 'lucide-react';
import { useState } from 'react';
import { AcceptDispatchBody } from './AcceptDispatch.tsx';
import { ApprovalButtons, AwaitingPill } from './Approval.tsx';
import { awaitingApproval } from './approval-state.ts';
import { db } from '../lib/db.ts';
import { ago } from '../lib/time.ts';
import { bigUnit, formatQty, fromBig, toBig } from '../lib/units.ts';

const problem = (e: unknown) =>
  e instanceof Error ? e.message : 'Couldn’t save. Check your connection.';

/** The order as a WhatsApp message to the vendor, or to pick a chat when they have no number. */
function vendorLink(order: StockOrder, shop: string): string {
  const text = [
    `Order ${String(order.number)} from ${shop}`,
    '',
    ...order.lines.map((l) => `${l.name}: ${formatQty(l.qty, l.unit)}`),
    ...(order.note ? ['', order.note] : []),
  ].join('\n');
  const phone = (order.vendor?.phone ?? '').replace(/\D/g, '').slice(-10);
  return `https://wa.me/${phone.length === 10 ? `91${phone}` : ''}?text=${encodeURIComponent(text)}`;
}

export function OrdersTab({
  orders,
  outlet,
  store,
  orgId,
  isOwner,
  myName,
  outletName,
  stock,
  onReceive,
  onChanged,
}: {
  orders: StockOrder[] | undefined;
  outlet: ManagedOutlet | undefined;
  store: ManagedOutlet | undefined;
  orgId: string;
  isOwner: boolean;
  /** Who accepts a dispatch here. */
  myName: string;
  outletName: (id: string) => string;
  stock: StockLevel[];
  /** A vendor's order came: opens the purchase form, filled in. */
  onReceive: (order: StockOrder) => void;
  onChanged: () => void;
}) {
  const [sending, setSending] = useState<StockOrder>();
  const [cancelling, setCancelling] = useState<StockOrder>();
  const [addingStore, setAddingStore] = useState(false);
  const [accepting, setAccepting] = useState<StockOrder>();

  const open = (orders ?? []).filter((o) => o.status === 'open' || o.status === 'sent');
  const closed = (orders ?? []).filter((o) => o.status === 'done' || o.status === 'cancelled');

  // Less than 30% left of what the store last sent: the store sees every outlet, an outlet its own.
  const isStore = outlet?.isStore ?? false;
  const runningLow = useQuery({
    queryKey: ['running-low', outlet?.id, isStore],
    enabled: outlet !== undefined && store !== undefined,
    queryFn: async () => {
      if (!outlet) return [];
      if (isStore) return fetchStoreRunningLow(db, outlet.id);
      const here = await fetchCounterStock(db, outlet.id);
      return here.runningLow.map((r) => ({ ...r, outletId: outlet.id, outletName: outlet.name }));
    },
  });

  const row = (o: StockOrder) => {
    const incoming = o.fromOutletId !== null && o.fromOutletId === outlet?.id;
    const who = incoming
      ? `For ${outletName(o.outletId) || 'another outlet'}`
      : `From ${o.vendor?.name ?? store?.name ?? 'the store'}`;
    return (
      <li key={o.id} aria-label={`Order ${String(o.number)}`} className="border-b border-line py-4">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <span className="num font-semibold">Order {o.number}</span>
          <span>{who}</span>
          {o.status === 'sent' ? (
            <StatusPill tone="warning" className="!h-6">
              On the way
            </StatusPill>
          ) : null}
          {o.status === 'done' ? (
            <StatusPill tone="success" className="!h-6">
              {incoming ? 'Sent' : 'Received'}
            </StatusPill>
          ) : null}
          {awaitingApproval(o) ? <AwaitingPill /> : null}
          {o.status === 'cancelled' ? (
            <StatusPill tone="neutral" className="!h-6">
              Cancelled
            </StatusPill>
          ) : null}
          <span className="text-sm text-ink-2">
            {o.placedBy}, {ago(o.createdAt)}
          </span>
        </div>
        <p className="num mt-1 text-ink-2">
          {o.lines
            .map((l) => {
              if (l.sentQty !== null && l.gotQty !== null && l.gotQty !== l.sentQty)
                return `${l.name} ${formatQty(l.gotQty, l.unit)} came of ${formatQty(l.sentQty, l.unit)} sent`;
              if (l.sentQty !== null)
                return `${l.name} ${formatQty(l.sentQty, l.unit)}${l.sentQty === l.qty ? '' : ` of ${formatQty(l.qty, l.unit)}`}`;
              return l.gotQty !== null && l.gotQty !== l.qty
                ? `${l.name} ${formatQty(l.gotQty, l.unit)} of ${formatQty(l.qty, l.unit)}`
                : `${l.name} ${formatQty(l.qty, l.unit)}`;
            })
            .join(' · ')}
        </p>
        {o.acceptedBy ? (
          <p className="mt-1 text-sm text-ink-2">Accepted by {o.acceptedBy}</p>
        ) : null}
        {o.note ? <p className="mt-1 text-sm">{o.note}</p> : null}
        {o.status === 'sent' ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {incoming ? (
              <p className="self-center text-sm text-ink-2">
                Waiting for {outletName(o.outletId) || 'the outlet'} to accept it
              </p>
            ) : (
              <Button
                variant="accent"
                onClick={() => {
                  setAccepting(o);
                }}
              >
                Accept
              </Button>
            )}
          </div>
        ) : null}
        {o.status === 'open' ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {awaitingApproval(o) ? (
              <ApprovalButtons order={o} isOwner={isOwner} onDone={onChanged} />
            ) : null}
            {awaitingApproval(o) ? null : incoming ? (
              <Button
                variant="accent"
                onClick={() => {
                  setSending(o);
                }}
              >
                Send
              </Button>
            ) : null}
            {o.vendor && !awaitingApproval(o) ? (
              <>
                <Button
                  variant="accent"
                  onClick={() => {
                    onReceive(o);
                  }}
                >
                  It’s here
                </Button>
                <Button asChild variant="secondary">
                  <a href={vendorLink(o, outletName(o.outletId))} target="_blank" rel="noreferrer">
                    <Icon icon={MessageCircle} size={18} />
                    WhatsApp
                  </a>
                </Button>
              </>
            ) : null}
            {!incoming && !o.vendor && !awaitingApproval(o) ? (
              <p className="self-center text-sm text-ink-2">
                Waiting for {store?.name ?? 'the store'} to send it
              </p>
            ) : null}
            <Button
              variant="ghost"
              onClick={() => {
                setCancelling(o);
              }}
            >
              Cancel order
            </Button>
          </div>
        ) : null}
      </li>
    );
  };

  return (
    <div className="flex flex-col gap-5">
      {!store && isOwner ? (
        <div className="flex flex-wrap items-center gap-4 border-b border-line pb-4">
          <p className="min-w-60 flex-1 text-ink-2">
            Do you buy in bulk and send stock to your outlets? Add a central store: outlets order
            from it, and it sends.
          </p>
          <Button
            variant="secondary"
            onClick={() => {
              setAddingStore(true);
            }}
          >
            <Icon icon={Warehouse} size={18} />
            Add a central store
          </Button>
        </div>
      ) : null}

      {(runningLow.data?.length ?? 0) > 0 ? (
        <section aria-label="Running low" className="rounded-md bg-warning-soft p-4">
          <h2 className="flex items-center gap-2 font-semibold">
            <Icon icon={TriangleAlert} size={18} className="text-warning" />
            Running low
          </h2>
          <p className="mt-1 text-sm text-ink-2">
            Less than 30% left of what {store?.name ?? 'the store'} last sent.
          </p>
          <ul className="mt-2">
            {runningLow.data?.map((r) => (
              <li key={`${r.outletId}-${r.materialId}`} className="num py-1">
                {isStore ? `${r.outletName}: ` : ''}
                <span className="font-medium">{r.name}</span>
                {` ${formatQty(Math.max(r.leftQty, 0), r.unit)} left of ${formatQty(r.sentQty, r.unit)} sent`}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {orders === undefined ? <p className="text-ink-2">Loading…</p> : null}
      {orders?.length === 0 ? (
        <p className="py-4 text-ink-2">
          No orders yet. Order stock works out what {outlet?.name ?? 'the outlet'} needs.
        </p>
      ) : null}
      {open.length > 0 ? (
        <section aria-label="Open orders">
          <h2 className="font-semibold">Open</h2>
          <ul>{open.map(row)}</ul>
        </section>
      ) : null}
      {closed.length > 0 ? (
        <section aria-label="Closed orders">
          <h2 className="font-semibold">Closed</h2>
          <ul>{closed.map(row)}</ul>
        </section>
      ) : null}

      <Dialog
        open={accepting !== undefined}
        onOpenChange={(next) => {
          if (!next) setAccepting(undefined);
        }}
      >
        {accepting ? (
          <AcceptDispatchBody
            key={accepting.id}
            dispatch={{
              id: accepting.id,
              number: accepting.number,
              lines: accepting.lines
                .filter((l) => (l.sentQty ?? 0) > 0)
                .map((l) => ({
                  materialId: l.materialId,
                  name: l.name,
                  unit: l.unit,
                  qty: l.sentQty ?? 0,
                })),
            }}
            from={store?.name ?? 'the store'}
            byName={myName}
            onDone={() => {
              setAccepting(undefined);
              onChanged();
              void runningLow.refetch();
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={sending !== undefined}
        onOpenChange={(next) => {
          if (!next) setSending(undefined);
        }}
      >
        {sending ? (
          <SendBody
            key={sending.id}
            order={sending}
            to={outletName(sending.outletId) || 'the outlet'}
            inStore={(id) =>
              stock.find((s) => s.outletId === sending.fromOutletId && s.materialId === id)?.qty ??
              0
            }
            onDone={() => {
              setSending(undefined);
              onChanged();
            }}
          />
        ) : null}
      </Dialog>

      <Dialog
        open={cancelling !== undefined}
        onOpenChange={(next) => {
          if (!next) setCancelling(undefined);
        }}
      >
        {cancelling ? (
          <CancelBody
            order={cancelling}
            onDone={() => {
              setCancelling(undefined);
              onChanged();
            }}
          />
        ) : null}
      </Dialog>

      <Dialog open={addingStore} onOpenChange={setAddingStore}>
        {addingStore ? (
          <StoreBody
            orgId={orgId}
            onDone={() => {
              setAddingStore(false);
              onChanged();
            }}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

/** The store says what it is really sending. */
function SendBody({
  order,
  to,
  inStore,
  onDone,
}: {
  order: StockOrder;
  to: string;
  inStore: (materialId: string) => number;
  onDone: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(order.lines.map((l) => [l.materialId, String(toBig(l.qty, l.unit))])),
  );
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    const lines = order.lines.map((l) => ({
      materialId: l.materialId,
      qty: fromBig(Number(qty[l.materialId] ?? '0'), l.unit),
    }));
    if (lines.some((l) => !Number.isFinite(l.qty))) {
      setError('Check the quantities.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await sendStockOrder(db, order.id, lines);
      toast({ title: `Order ${String(order.number)} sent to ${to}`, tone: 'success' });
      onDone();
    } catch (e) {
      setError(problem(e));
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={`Send order ${String(order.number)} to ${to}`}
      description="Change a quantity if you’re sending less, or 0 if there is none. The stock moves when you send."
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button variant="accent" size="lg" busy={busy} onClick={() => void send()}>
            Send
          </Button>
        </>
      }
    >
      <ul>
        {order.lines.map((l) => {
          const have = inStore(l.materialId);
          const short = fromBig(Number(qty[l.materialId] ?? '0'), l.unit) > have;
          return (
            <li
              key={l.materialId}
              className="grid grid-cols-[1fr_8rem] items-center gap-3 border-b border-line py-2 last:border-0"
            >
              <div className="min-w-0">
                <p className="font-medium">{l.name}</p>
                <p className={`num text-sm ${short ? 'text-danger' : 'text-ink-2'}`}>
                  Asked for {formatQty(l.qty, l.unit)} · store has {formatQty(have, l.unit)}
                </p>
              </div>
              <Input
                label={`${l.name} (${bigUnit(l.unit)})`}
                hideLabel
                numeric
                inputMode="decimal"
                suffix={bigUnit(l.unit)}
                value={qty[l.materialId] ?? ''}
                onChange={(e) => {
                  setQty({ ...qty, [l.materialId]: e.target.value.replace(/[^\d.]/g, '') });
                }}
              />
            </li>
          );
        })}
      </ul>
    </DialogContent>
  );
}

function CancelBody({ order, onDone }: { order: StockOrder; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent
      title={`Cancel order ${String(order.number)}?`}
      description={
        order.vendor
          ? `Tell ${order.vendor.name} as well: Counter doesn’t message them.`
          : 'Nothing has been sent, so no stock moves.'
      }
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button
            variant="danger"
            size="lg"
            busy={busy}
            onClick={() => {
              setBusy(true);
              cancelStockOrder(db, order.id)
                .then(onDone)
                .catch((e: unknown) => {
                  setError(problem(e));
                  setBusy(false);
                });
            }}
          >
            Cancel order
          </Button>
        </>
      }
    />
  );
}

function StoreBody({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const [name, setName] = useState('Central store');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <DialogContent
      title="Add a central store"
      description="It holds stock and never bills. Record what you buy for it as purchases there. To let a manager run it, tick it for them under Staff."
      footer={
        <Button
          variant="accent"
          size="lg"
          busy={busy}
          disabled={name.trim() === ''}
          onClick={() => {
            setBusy(true);
            createStore(db, orgId, name)
              .then(() => {
                toast({ title: `${name.trim()} added`, tone: 'success' });
                onDone();
              })
              .catch((e: unknown) => {
                setError(problem(e));
                setBusy(false);
              });
          }}
        >
          Add store
        </Button>
      }
    >
      <Input
        label="Name"
        maxLength={60}
        value={name}
        {...(error ? { error } : {})}
        onChange={(e) => {
          setName(e.target.value);
        }}
      />
    </DialogContent>
  );
}
