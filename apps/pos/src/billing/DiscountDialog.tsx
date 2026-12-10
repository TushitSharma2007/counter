import type { DiscountPreset } from '@repo/db';
import { discountAmount, type BillDiscount } from '@repo/pos-core';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Input,
  NumberPad,
  PriceTag,
  Segmented,
} from '@repo/ui';
import { useState } from 'react';
import { DISCOUNT_REASONS, DISCOUNT_STEPS_BP } from './options.ts';

type Kind = 'percent' | 'amount';

/** A discount on the whole bill: a percentage or a rupee amount, and why. */
export function DiscountDialog({
  open,
  current,
  basePaise,
  presets,
  onClose,
  onApply,
}: {
  open: boolean;
  current: BillDiscount | undefined;
  /** What the bill comes to before this discount (after any item discounts). */
  basePaise: number;
  /** The owner's named discounts. */
  presets: DiscountPreset[];
  onClose: () => void;
  onApply: (discount: BillDiscount | null) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? (
        <DiscountBody current={current} basePaise={basePaise} presets={presets} onApply={onApply} />
      ) : null}
    </Dialog>
  );
}

function DiscountBody({
  current,
  basePaise,
  presets,
  onApply,
}: {
  current: BillDiscount | undefined;
  basePaise: number;
  presets: DiscountPreset[];
  onApply: (discount: BillDiscount | null) => void;
}) {
  const [kind, setKind] = useState<Kind>(current?.discount.kind ?? 'percent');
  const [value, setValue] = useState(
    current
      ? current.discount.kind === 'percent'
        ? String(current.discount.bp / 100)
        : String(current.discount.paise / 100)
      : '',
  );
  const [reason, setReason] = useState(current?.reason ?? '');

  const number = Number(value || '0');
  const discount =
    kind === 'percent'
      ? { kind, bp: Math.round(Math.min(number, 100) * 100) }
      : { kind, paise: Math.round(number * 100) };
  const off = discountAmount(discount, basePaise);
  const ok = off > 0 && reason.trim().length > 0;

  return (
    <DialogContent
      title="Discount on the bill"
      description={`The bill comes to ${formatINR(basePaise)} before this discount.`}
      size="lg"
      footer={
        <>
          {current ? (
            <Button
              variant="ghost"
              onClick={() => {
                onApply(null);
              }}
              className="mr-auto text-danger"
            >
              Remove discount
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="lg"
            disabled={!ok}
            onClick={() => {
              onApply({ discount, reason: reason.trim() });
            }}
          >
            Take {formatINR(off)} off
          </Button>
        </>
      }
    >
      <div className="grid gap-5 sm:grid-cols-[1fr_16rem]">
        <div className="flex flex-col gap-4">
          {presets.length > 0 ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Your discounts">
              {presets.map((p) => {
                const on =
                  reason === p.name &&
                  kind === p.kind &&
                  (discount.kind === 'percent' ? discount.bp : discount.paise) === p.value;
                return (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      setKind(p.kind);
                      setValue(String(p.value / 100));
                      setReason(p.name);
                    }}
                    className={cx(
                      'h-12 rounded-md border px-4 font-medium',
                      on
                        ? 'border-accent bg-accent-soft'
                        : 'border-line-strong bg-surface active:bg-sunken',
                    )}
                  >
                    {p.name}{' '}
                    <span className="num text-ink-2">
                      {p.kind === 'percent' ? `${String(p.value / 100)}%` : formatINR(p.value)}
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}
          <Segmented
            label="Discount as"
            value={kind}
            options={[
              { value: 'percent', label: 'Percent' },
              { value: 'amount', label: 'Rupees' },
            ]}
            onChange={(next) => {
              setKind(next);
              setValue('');
            }}
          />
          <div className="flex items-baseline justify-between border-b border-line pb-2">
            <span className="text-ink-2">
              {kind === 'percent' ? `${String(Math.min(number, 100))}% off` : 'Off'}
            </span>
            <PriceTag paise={off} size="lg" className="text-success" />
          </div>
          {kind === 'percent' ? (
            <div className="flex flex-wrap gap-2" role="group" aria-label="Quick percent">
              {DISCOUNT_STEPS_BP.map((bp) => (
                <button
                  key={bp}
                  type="button"
                  aria-pressed={discount.kind === 'percent' && discount.bp === bp}
                  onClick={() => {
                    setValue(String(bp / 100));
                  }}
                  className={cx(
                    'h-11 min-w-16 rounded-md border px-3 font-medium',
                    discount.kind === 'percent' && discount.bp === bp
                      ? 'border-accent bg-accent-soft'
                      : 'border-line-strong bg-surface active:bg-sunken',
                  )}
                >
                  {bp / 100}%
                </button>
              ))}
            </div>
          ) : null}
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-sm font-medium text-ink-2">Why?</legend>
            <div className="flex flex-wrap gap-2">
              {DISCOUNT_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={reason === r}
                  onClick={() => {
                    setReason(r);
                  }}
                  className={cx(
                    'h-11 rounded-full border px-4 text-sm font-medium',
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
              value={DISCOUNT_REASONS.includes(reason) ? '' : reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </fieldset>
        </div>
        <NumberPad
          label={kind === 'percent' ? 'Discount percent' : 'Discount in rupees'}
          className="self-start"
          value={value}
          onChange={setValue}
          maxLength={kind === 'percent' ? 3 : 6}
        />
      </div>
    </DialogContent>
  );
}
