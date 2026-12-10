import {
  fetchStockNeeds,
  placeStockOrder,
  type ManagedOutlet,
  type MaterialNeed,
  type Vendor,
} from '@repo/db';
import { toOrder } from '@repo/pos-core';
import { Button, Dialog, DialogContent, Input, Segmented, Select } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bigUnit, formatQty, fromBig, toBig } from '../lib/units.ts';

/** What an outlet needs, worked out from what it uses, and who to ask for it. */
export function OrderDialog({
  open,
  outlet,
  store,
  vendors,
  onClose,
  onDone,
}: {
  open: boolean;
  outlet: ManagedOutlet | undefined;
  store: ManagedOutlet | undefined;
  vendors: Vendor[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open && outlet ? (
        <OrderBody
          outlet={outlet}
          // The store itself orders from vendors only.
          store={outlet.isStore ? undefined : store}
          vendors={vendors.filter((v) => v.isActive)}
          onDone={onDone}
        />
      ) : null}
    </Dialog>
  );
}

const STORE = 'store';

function OrderBody({
  outlet,
  store,
  vendors,
  onDone,
}: {
  outlet: ManagedOutlet;
  store: ManagedOutlet | undefined;
  vendors: Vendor[];
  onDone: (message: string) => void;
}) {
  const needs = useQuery({
    queryKey: ['stock-needs', outlet.id],
    queryFn: () => fetchStockNeeds(db, outlet.id),
    staleTime: 0,
  });
  const [from, setFrom] = useState(store ? STORE : (vendors[0]?.id ?? ''));
  const [days, setDays] = useState<'3' | '7' | '14'>('7');
  /** Typed over the suggestion, in kg, L or pieces. */
  const [typed, setTyped] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const suggested = (n: MaterialNeed) => toOrder(n, Number(days));
  // A vendor is asked only for what can be bought, and not for what comes from another vendor.
  const offered = (needs.data ?? []).filter((n) => from === STORE || !n.madeHere);
  const theirs = (n: MaterialNeed) =>
    from === STORE || n.lastVendorId === null || n.lastVendorId === from;
  const value = (n: MaterialNeed) => {
    const own = typed[n.materialId];
    if (own !== undefined) return own;
    const qty = theirs(n) ? suggested(n) : 0;
    return qty > 0 ? String(toBig(qty, n.unit)) : '';
  };
  const needed = offered.filter(
    (n) => typed[n.materialId] !== undefined || (theirs(n) && suggested(n) > 0),
  );
  const shown = showAll ? offered : needed;
  const lines = offered
    .map((n) => ({ materialId: n.materialId, qty: fromBig(Number(value(n) || '0'), n.unit) }))
    .filter((l) => l.qty !== 0);

  const save = async () => {
    if (lines.some((l) => !Number.isFinite(l.qty))) {
      setError('Check the quantities.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { number } = await placeStockOrder(db, {
        outletId: outlet.id,
        ...(from === STORE ? { fromOutletId: store?.id ?? '' } : { vendorId: from }),
        ...(note.trim() ? { note } : {}),
        lines,
      });
      onDone(
        from === STORE
          ? `Order ${String(number)} sent to ${store?.name ?? 'the store'}`
          : `Order ${String(number)} saved. Send it to the vendor on WhatsApp.`,
      );
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Couldn’t save. Check your connection.');
    }
  };

  const nobody = !store && vendors.length === 0;
  return (
    <DialogContent
      title={`Order stock for ${outlet.name}`}
      description="Filled in from what it uses, what is there and what is already on order. Change anything."
      size="lg"
      footer={
        <>
          {error ? (
            <p role="alert" className="mr-auto text-sm text-danger">
              {error}
            </p>
          ) : null}
          <Button
            variant="accent"
            size="lg"
            busy={busy}
            disabled={lines.length === 0 || from === ''}
            onClick={() => void save()}
          >
            {lines.length === 0
              ? 'Nothing to order'
              : `Order ${String(lines.length)} ${lines.length === 1 ? 'material' : 'materials'}`}
          </Button>
        </>
      }
    >
      {nobody ? (
        <p className="text-ink-2">
          Add a vendor first (Purchases tab), or a central store (Orders tab).
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid items-end gap-3 sm:grid-cols-2">
            <Select
              label="From"
              value={from}
              options={[
                ...(store ? [{ value: STORE, label: store.name }] : []),
                ...vendors.map((v) => ({ value: v.id, label: v.name })),
              ]}
              onChange={(e) => {
                setFrom(e.target.value);
                setTyped({});
              }}
            />
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-ink-2">Enough to last</span>
              <Segmented
                label="Enough to last"
                value={days}
                options={[
                  { value: '3', label: '3 days' },
                  { value: '7', label: '7 days' },
                  { value: '14', label: '14 days' },
                ]}
                onChange={setDays}
              />
            </div>
          </div>

          {needs.isPending ? <p className="text-ink-2">Working out what’s needed…</p> : null}
          {needs.isError ? (
            <p className="text-danger">Couldn’t load. Check your connection and try again.</p>
          ) : null}
          {needs.data && shown.length === 0 ? (
            <p className="text-ink-2">
              {offered.length === 0
                ? 'No materials yet. Add them in the Materials tab.'
                : 'Nothing is needed for these days. Show all materials to order anyway.'}
            </p>
          ) : null}
          <ul>
            {shown.map((n) => (
              <li
                key={n.materialId}
                className="grid grid-cols-[1fr_8rem] items-center gap-3 border-b border-line py-2 last:border-0"
              >
                <div className="min-w-0">
                  <p className="font-medium">{n.name}</p>
                  <p className="num text-sm text-ink-2">
                    Has {formatQty(n.qty, n.unit)}
                    {n.dailyUse > 0 ? ` · uses ${formatQty(n.dailyUse, n.unit)} a day` : ''}
                    {n.onOrder > 0 ? ` · ${formatQty(n.onOrder, n.unit)} on order` : ''}
                  </p>
                </div>
                <Input
                  label={`${n.name} (${bigUnit(n.unit)})`}
                  hideLabel
                  numeric
                  inputMode="decimal"
                  suffix={bigUnit(n.unit)}
                  value={value(n)}
                  onChange={(e) => {
                    setTyped({ ...typed, [n.materialId]: e.target.value.replace(/[^\d.]/g, '') });
                  }}
                />
              </li>
            ))}
          </ul>
          {needs.data && offered.length > needed.length ? (
            <Button
              size="sm"
              variant="secondary"
              className="self-start"
              aria-expanded={showAll}
              onClick={() => {
                setShowAll(!showAll);
              }}
            >
              {showAll ? 'Show only what’s needed' : `Show all ${String(offered.length)} materials`}
            </Button>
          ) : null}
          <Input
            label="Note (optional)"
            placeholder="e.g. Before 9 am"
            maxLength={200}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
        </div>
      )}
    </DialogContent>
  );
}
