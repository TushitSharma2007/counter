import { discountAmount, type CartLine, type Discount } from '@repo/pos-core';
import { Button, cx, Dialog, DialogContent, formatINR, Input } from '@repo/ui';
import { useState } from 'react';
import { LINE_NOTES } from './options.ts';

const LINE_STEPS: { label: string; discount: Discount | null }[] = [
  { label: 'None', discount: null },
  { label: '10%', discount: { kind: 'percent', bp: 1_000 } },
  { label: '25%', discount: { kind: 'percent', bp: 2_500 } },
  { label: '50%', discount: { kind: 'percent', bp: 5_000 } },
  { label: 'Free', discount: { kind: 'percent', bp: 10_000 } },
];

const same = (a: Discount | null, b: Discount | null) => JSON.stringify(a) === JSON.stringify(b);

/** One item on the bill: a note for whoever makes it, and a discount on just this item. */
export function LineDialog({
  line,
  discounts = true,
  onClose,
  onSave,
  onRemove,
}: {
  line: CartLine | undefined;
  /** Off for a captain: discounts are for the counter. */
  discounts?: boolean;
  onClose: () => void;
  onSave: (v: { note: string; discount: Discount | null }) => void;
  onRemove: () => void;
}) {
  return (
    <Dialog
      open={line !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {line ? (
        <LineBody
          key={line.key}
          line={line}
          discounts={discounts}
          onSave={onSave}
          onRemove={onRemove}
        />
      ) : null}
    </Dialog>
  );
}

function LineBody({
  line,
  discounts,
  onSave,
  onRemove,
}: {
  line: CartLine;
  discounts: boolean;
  onSave: (v: { note: string; discount: Discount | null }) => void;
  onRemove: () => void;
}) {
  const [note, setNote] = useState(line.note ?? '');
  const [discount, setDiscount] = useState<Discount | null>(line.discount ?? null);
  const [rupees, setRupees] = useState(
    line.discount?.kind === 'amount' ? String(line.discount.paise / 100) : '',
  );
  const gross = line.unitPaise * line.qty;
  const off = discount ? discountAmount(discount, gross) : 0;

  const toggleNote = (chip: string) => {
    const parts = note
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    setNote((parts.includes(chip) ? parts.filter((p) => p !== chip) : [...parts, chip]).join(', '));
  };

  return (
    <DialogContent
      title={line.qty > 1 ? `${line.name} × ${String(line.qty)}` : line.name}
      description={`${formatINR(gross)}${off > 0 ? `, ${formatINR(gross - off)} after discount` : ''}`}
      footer={
        <>
          <Button variant="ghost" onClick={onRemove} className="mr-auto text-danger">
            Remove item
          </Button>
          <Button
            variant="accent"
            size="lg"
            onClick={() => {
              onSave({ note: note.trim(), discount });
            }}
          >
            Done
          </Button>
        </>
      }
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink-2">Note</legend>
        <div className="flex flex-wrap gap-2">
          {LINE_NOTES.map((chip) => {
            const on = note
              .split(',')
              .map((p) => p.trim())
              .includes(chip);
            return (
              <button
                key={chip}
                type="button"
                aria-pressed={on}
                onClick={() => {
                  toggleNote(chip);
                }}
                className={cx(
                  'h-11 rounded-full border px-4 text-sm font-medium',
                  on ? 'border-ink bg-ink text-canvas' : 'border-line-strong bg-surface',
                )}
              >
                {chip}
              </button>
            );
          })}
        </div>
        <Input
          label="Note for this item"
          hideLabel
          placeholder="Or type a note"
          maxLength={140}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
      </fieldset>

      {discounts ? (
        <fieldset className="mt-4 flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink-2">Discount on this item</legend>
          <div className="flex flex-wrap gap-2">
            {LINE_STEPS.map((step) => (
              <button
                key={step.label}
                type="button"
                aria-pressed={same(discount, step.discount)}
                onClick={() => {
                  setDiscount(step.discount);
                  setRupees('');
                }}
                className={cx(
                  'h-11 min-w-16 rounded-md border px-3 font-medium',
                  same(discount, step.discount)
                    ? 'border-accent bg-accent-soft'
                    : 'border-line-strong bg-surface active:bg-sunken',
                )}
              >
                {step.label}
              </button>
            ))}
          </div>
          <Input
            label="Or rupees off"
            prefix="₹"
            numeric
            value={rupees}
            onChange={(e) => {
              const v = e.target.value.replace(/[^\d.]/g, '');
              setRupees(v);
              const paise = Math.round(Number(v || '0') * 100);
              setDiscount(paise > 0 ? { kind: 'amount', paise } : null);
            }}
          />
        </fieldset>
      ) : null}
    </DialogContent>
  );
}
