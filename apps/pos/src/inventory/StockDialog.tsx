import {
  receiveStockOrder,
  recordPurchase,
  recordStockChange,
  transferStock,
  type ManagedOutlet,
  type Material,
  type StockLevel,
  type StockOrder,
  type Vendor,
} from '@repo/db';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Icon,
  Input,
  parseRupees,
  Select,
} from '@repo/ui';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bigUnit, formatQty, fromBig, smallUnit, toBig } from '../lib/units.ts';

export type StockMode = 'purchase' | 'wastage' | 'count' | 'transfer';

const TITLE: Record<StockMode, string> = {
  purchase: 'Record a purchase',
  wastage: 'Record wastage',
  count: 'Stock count',
  transfer: 'Send stock to another outlet',
};

const WASTE_REASONS = ['Spilled', 'Expired', 'Spoiled', 'Made wrong', 'Staff meal'];

interface Line {
  materialId: string;
  qty: string;
  amount: string;
}

const blank = (): Line => ({ materialId: '', qty: '', amount: '' });

/**
 * Purchases, wastage, counts and transfers: one outlet (or two), a few materials, a reason. A
 * vendor's order that came is a purchase, filled in from the order and closing it.
 */
export function StockDialog({
  mode,
  order,
  outlets,
  outletId,
  materials,
  vendors,
  stock,
  today,
  onClose,
  onDone,
}: {
  mode: StockMode | undefined;
  order?: StockOrder | undefined;
  outlets: ManagedOutlet[];
  outletId: string;
  materials: Material[];
  vendors: Vendor[];
  stock: StockLevel[];
  today: string;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <Dialog
      open={mode !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {mode ? (
        <StockBody
          key={`${mode}${order?.id ?? ''}`}
          mode={mode}
          order={order}
          outlets={outlets}
          initialOutlet={order?.outletId ?? (outletId || (outlets[0]?.id ?? ''))}
          materials={materials.filter((m) => m.isActive)}
          vendors={vendors.filter((v) => v.isActive)}
          stock={stock}
          today={today}
          onDone={onDone}
        />
      ) : null}
    </Dialog>
  );
}

function StockBody({
  mode,
  order,
  outlets,
  initialOutlet,
  materials,
  vendors,
  stock,
  today,
  onDone,
}: {
  mode: StockMode;
  order: StockOrder | undefined;
  outlets: ManagedOutlet[];
  initialOutlet: string;
  materials: Material[];
  vendors: Vendor[];
  stock: StockLevel[];
  today: string;
  onDone: (message: string) => void;
}) {
  const [outletId, setOutletId] = useState(initialOutlet);
  const [toOutletId, setToOutletId] = useState(
    outlets.find((o) => o.id !== initialOutlet)?.id ?? '',
  );
  const [vendorId, setVendorId] = useState(order?.vendor?.id ?? '');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState('');
  const [lines, setLines] = useState<Line[]>(
    order
      ? order.lines.map((l) => ({
          materialId: l.materialId,
          qty: String(toBig(l.qty, l.unit)),
          amount: '',
        }))
      : [blank()],
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const material = (id: string) => materials.find((m) => m.id === id);
  // Wastage is weighed in grams and millilitres; buying, counting and sending in kilos and litres.
  const small = mode === 'wastage';
  const unitOf = (m: Material | undefined) =>
    m ? (small ? smallUnit(m.unit) : bigUnit(m.unit)) : '';
  const inStock = (materialId: string) =>
    stock.find((s) => s.outletId === outletId && s.materialId === materialId);
  const total = lines.reduce((s, l) => s + (parseRupees(l.amount) ?? 0), 0);

  const set = (i: number, patch: Partial<Line>) => {
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  };

  const save = async () => {
    const filled = lines.filter((l) => l.materialId && l.qty.trim() !== '');
    if (filled.length === 0) {
      setError('Add at least one material and how much.');
      return;
    }
    const parsed = filled.map((l) => {
      const m = material(l.materialId);
      const typed = Number(l.qty);
      return {
        materialId: l.materialId,
        qty: m && !small ? fromBig(typed, m.unit) : typed,
        totalPaise: parseRupees(l.amount) ?? 0,
      };
    });
    if (
      parsed.some((l) => !Number.isFinite(l.qty) || l.qty < 0 || (mode !== 'count' && l.qty === 0))
    ) {
      setError('Check the quantities.');
      return;
    }
    // A blank amount would make the material cost nothing from now on.
    if (mode === 'purchase' && filled.some((l) => parseRupees(l.amount) === undefined)) {
      setError('Enter what each one cost. Put 0 if it was free.');
      return;
    }
    if (mode === 'wastage' && !reason.trim()) {
      setError('Say why it was thrown away.');
      return;
    }
    if (mode === 'transfer' && (!toOutletId || toOutletId === outletId)) {
      setError('Pick the outlet it goes to.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (mode === 'purchase') {
        const purchase = {
          outletId,
          ...(vendorId ? { vendorId } : {}),
          ...(invoiceRef.trim() ? { invoiceRef } : {}),
          purchasedOn: date,
          lines: parsed.map(({ materialId, qty, totalPaise }) => ({ materialId, qty, totalPaise })),
        };
        if (order) await receiveStockOrder(db, order.id, purchase);
        else await recordPurchase(db, purchase);
        onDone(`Purchase of ${formatINR(total)} added to stock`);
      } else if (mode === 'transfer') {
        await transferStock(db, {
          fromOutletId: outletId,
          toOutletId,
          ...(reason.trim() ? { note: reason } : {}),
          lines: parsed.map(({ materialId, qty }) => ({ materialId, qty })),
        });
        onDone('Stock sent');
      } else {
        const changed = await recordStockChange(db, {
          outletId,
          kind: mode,
          ...(reason.trim() ? { reason } : {}),
          lines: parsed.map(({ materialId, qty }) => ({ materialId, qty })),
        });
        onDone(
          mode === 'wastage' ? 'Wastage recorded' : `Count saved, ${String(changed)} corrected`,
        );
      }
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Couldn’t save. Check your connection.');
    }
  };

  return (
    <DialogContent
      title={order ? `Order ${String(order.number)} is here` : TITLE[mode]}
      {...(mode === 'count'
        ? { description: 'Enter what is actually there. The difference is recorded.' }
        : order
          ? { description: 'Check it against the vendor’s bill: what came, and what each cost.' }
          : {})}
      size="lg"
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button variant="accent" size="lg" busy={busy} onClick={() => void save()}>
            {mode === 'purchase' ? `Add ${formatINR(total)} to stock` : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Select
            label={mode === 'transfer' ? 'From' : 'Outlet'}
            value={outletId}
            disabled={order !== undefined}
            options={outlets.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(e) => {
              setOutletId(e.target.value);
            }}
          />
          {mode === 'transfer' ? (
            <Select
              label="To"
              value={toOutletId}
              options={outlets
                .filter((o) => o.id !== outletId)
                .map((o) => ({ value: o.id, label: o.name }))}
              onChange={(e) => {
                setToOutletId(e.target.value);
              }}
            />
          ) : null}
          {mode === 'purchase' ? (
            <>
              <Select
                label="Vendor"
                value={vendorId}
                options={[
                  { value: '', label: 'No vendor' },
                  ...vendors.map((v) => ({ value: v.id, label: v.name })),
                ]}
                onChange={(e) => {
                  setVendorId(e.target.value);
                }}
              />
              <Input
                label="Date"
                type="date"
                value={date}
                max={today}
                onChange={(e) => {
                  if (e.target.value) setDate(e.target.value);
                }}
              />
            </>
          ) : null}
        </div>
        {mode === 'purchase' ? (
          <Input
            label="Bill / invoice no. (optional)"
            maxLength={40}
            value={invoiceRef}
            onChange={(e) => {
              setInvoiceRef(e.target.value);
            }}
          />
        ) : null}

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 text-sm font-medium text-ink-2">Materials</legend>
          {materials.length === 0 ? (
            <p className="text-sm text-ink-2">Add materials first (Materials tab).</p>
          ) : null}
          {lines.map((line, i) => {
            const m = material(line.materialId);
            const have = inStock(line.materialId);
            return (
              <div
                key={i}
                className={cx(
                  'grid items-end gap-2',
                  mode === 'purchase'
                    ? 'grid-cols-[1fr_6.5rem_7rem_auto]'
                    : 'grid-cols-[1fr_8rem_auto]',
                )}
              >
                <Select
                  label={`Material ${String(i + 1)}`}
                  hideLabel={i > 0}
                  value={line.materialId}
                  options={[
                    { value: '', label: 'Pick…' },
                    ...materials.map((mat) => ({ value: mat.id, label: mat.name })),
                  ]}
                  onChange={(e) => {
                    const chosen = e.target.value;
                    const current = inStock(chosen);
                    const chosenMaterial = material(chosen);
                    set(i, {
                      materialId: chosen,
                      ...(mode === 'count' && current && chosenMaterial
                        ? { qty: String(toBig(current.qty, chosenMaterial.unit)) }
                        : {}),
                    });
                  }}
                />
                <Input
                  label={m ? `Qty (${unitOf(m)})` : 'Qty'}
                  hideLabel={i > 0}
                  numeric
                  inputMode="decimal"
                  value={line.qty}
                  {...(have && m && mode !== 'purchase'
                    ? { hint: `Has ${formatQty(have.qty, m.unit)}` }
                    : {})}
                  onChange={(e) => {
                    set(i, { qty: e.target.value.replace(/[^\d.]/g, '') });
                  }}
                />
                {mode === 'purchase' ? (
                  <Input
                    label="Amount"
                    hideLabel={i > 0}
                    prefix="₹"
                    numeric
                    value={line.amount}
                    onChange={(e) => {
                      set(i, { amount: e.target.value });
                    }}
                  />
                ) : null}
                <Button
                  variant="ghost"
                  aria-label={`Remove material ${String(i + 1)}`}
                  disabled={lines.length === 1}
                  className="w-tap px-0"
                  onClick={() => {
                    setLines(lines.filter((_, j) => j !== i));
                  }}
                >
                  <Icon icon={X} size={16} />
                </Button>
              </div>
            );
          })}
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() => {
              setLines([...lines, blank()]);
            }}
          >
            <Icon icon={Plus} size={16} />
            Another material
          </Button>
        </fieldset>

        {mode === 'wastage' ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium text-ink-2">Why?</legend>
            <div className="flex flex-wrap gap-2">
              {WASTE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => {
                    setReason(r);
                  }}
                  className={cx(
                    'h-10 rounded-full border px-3.5 text-sm font-medium',
                    reason === r
                      ? 'border-ink bg-ink text-canvas'
                      : 'border-line-strong bg-surface',
                  )}
                >
                  {r}
                </button>
              ))}
            </div>
            <Input
              label="Reason"
              hideLabel
              placeholder="Or type the reason"
              maxLength={120}
              value={WASTE_REASONS.includes(reason) ? '' : reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </fieldset>
        ) : null}
        {mode === 'transfer' ? (
          <Input
            label="Note (optional)"
            maxLength={120}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
            }}
          />
        ) : null}
      </div>
    </DialogContent>
  );
}
