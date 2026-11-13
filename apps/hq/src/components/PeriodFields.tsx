import { PAYMENT_METHODS } from '@repo/db/hq';
import { Button, Input, Select, Switch } from '@repo/ui';
import type { PeriodDraft } from '../forms.ts';
import { addDays, METHOD_LABEL, periodEnd } from '../lib.ts';

const LENGTHS = [
  { label: '14-day trial', apply: (start: string) => addDays(start, 13) },
  { label: '1 month', apply: (start: string) => periodEnd(start, 1) },
  { label: '3 months', apply: (start: string) => periodEnd(start, 3) },
  { label: '6 months', apply: (start: string) => periodEnd(start, 6) },
  { label: '1 year', apply: (start: string) => periodEnd(start, 12) },
];

/** Dates, agreed price and (once it's in) the payment, for one subscription period. */
export function PeriodFields({
  value,
  onChange,
  errors,
  prefix = '',
}: {
  value: PeriodDraft;
  onChange: (next: PeriodDraft) => void;
  errors: Record<string, string>;
  /** Where these fields sit in the form's errors, e.g. "period.". */
  prefix?: string;
}) {
  const set = (patch: Partial<PeriodDraft>) => {
    onChange({ ...value, ...patch });
  };
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <Input
          label="Starts on"
          type="date"
          value={value.startsOn}
          {...(errors[`${prefix}startsOn`] ? { error: errors[`${prefix}startsOn`] } : {})}
          onChange={(e) => {
            set({ startsOn: e.target.value });
          }}
        />
        <Input
          label="Ends on (last day)"
          type="date"
          value={value.endsOn}
          min={value.startsOn}
          {...(errors[`${prefix}endsOn`] ? { error: errors[`${prefix}endsOn`] } : {})}
          onChange={(e) => {
            set({ endsOn: e.target.value });
          }}
        />
        <Input
          label="Agreed price"
          prefix="₹"
          numeric
          placeholder="0 for a free trial"
          value={value.amount}
          {...(errors[`${prefix}amountPaise`] ? { error: 'Enter the price in rupees' } : {})}
          onChange={(e) => {
            set({ amount: e.target.value });
          }}
        />
      </div>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Period length">
        {LENGTHS.map((l) => (
          <Button
            key={l.label}
            size="sm"
            variant="secondary"
            onClick={() => {
              set({ endsOn: l.apply(value.startsOn) });
            }}
          >
            {l.label}
          </Button>
        ))}
      </div>
      <Switch
        label="Paid"
        text="Payment received"
        checked={value.paid}
        onChange={(paid) => {
          set({ paid });
        }}
        className="self-start"
      />
      {value.paid ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Paid on"
            type="date"
            value={value.paidOn}
            onChange={(e) => {
              set({ paidOn: e.target.value });
            }}
          />
          <Select
            label="How"
            value={value.method}
            options={PAYMENT_METHODS.map((m) => ({ value: m, label: METHOD_LABEL[m] }))}
            onChange={(e) => {
              set({ method: e.target.value as PeriodDraft['method'] });
            }}
          />
          <Input
            label="Reference (UTR, cheque no.)"
            value={value.reference}
            maxLength={120}
            onChange={(e) => {
              set({ reference: e.target.value });
            }}
          />
        </div>
      ) : null}
      <Input
        label="Note (optional)"
        placeholder="e.g. Diwali offer, 2 outlets"
        value={value.note}
        maxLength={500}
        onChange={(e) => {
          set({ note: e.target.value });
        }}
      />
    </div>
  );
}
