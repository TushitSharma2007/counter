import {
  EXPENSE_CATEGORIES,
  ExpenseInput,
  PAID_VIA,
  type Expense,
  type ManagedOutlet,
} from '@repo/db';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  Input,
  parseRupees,
  rupeesText,
  Segmented,
  Select,
} from '@repo/ui';
import { useState } from 'react';

const PAID_LABEL: Record<(typeof PAID_VIA)[number], string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank',
  card: 'Card',
  cheque: 'Cheque',
};

export interface ExpenseDraft {
  existing?: Expense;
  spentOn: string;
  outletId: string | null;
}

/** Add or correct one expense: when, where, what for, how much, how it was paid. */
export function ExpenseDialog({
  draft,
  orgId,
  outlets,
  isOwner,
  onClose,
  onSave,
  onRemove,
}: {
  draft: ExpenseDraft | undefined;
  orgId: string;
  outlets: ManagedOutlet[];
  /** Only owners record business-wide expenses (rent of the whole business, the accountant). */
  isOwner: boolean;
  onClose: () => void;
  onSave: (input: ExpenseInput) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  return (
    <Dialog
      open={draft !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {draft ? (
        <ExpenseBody
          key={draft.existing?.id ?? 'new'}
          draft={draft}
          orgId={orgId}
          outlets={outlets}
          isOwner={isOwner}
          onSave={onSave}
          onRemove={onRemove}
        />
      ) : null}
    </Dialog>
  );
}

function ExpenseBody({
  draft,
  orgId,
  outlets,
  isOwner,
  onSave,
  onRemove,
}: {
  draft: ExpenseDraft;
  orgId: string;
  outlets: ManagedOutlet[];
  isOwner: boolean;
  onSave: (input: ExpenseInput) => Promise<void>;
  onRemove: (id: string) => Promise<void>;
}) {
  const e = draft.existing;
  const [spentOn, setSpentOn] = useState(e?.spentOn ?? draft.spentOn);
  const [outletId, setOutletId] = useState(
    e ? (e.outletId ?? '') : (draft.outletId ?? (isOwner ? '' : (outlets[0]?.id ?? ''))),
  );
  const [category, setCategory] = useState(e?.category ?? '');
  const [amount, setAmount] = useState(e ? rupeesText(e.amountPaise) : '');
  const [paidVia, setPaidVia] = useState<(typeof PAID_VIA)[number]>(e?.paidVia ?? 'cash');
  const [vendor, setVendor] = useState(e?.vendor ?? '');
  const [note, setNote] = useState(e?.note ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = () => {
    const input = {
      ...(e ? { id: e.id } : {}),
      orgId,
      outletId: outletId || null,
      spentOn,
      category,
      amountPaise: parseRupees(amount) ?? 0,
      paidVia,
      vendor,
      note,
    };
    const parsed = ExpenseInput.safeParse(input);
    if (!parsed.success) {
      const out: Record<string, string> = {};
      for (const issue of parsed.error.issues) out[String(issue.path[0])] ??= issue.message;
      setErrors(out);
      return;
    }
    setBusy(true);
    onSave(input).catch(() => {
      setBusy(false);
      setErrors({ form: 'Couldn’t save it. Check your connection and try again.' });
    });
  };

  return (
    <DialogContent
      title={e ? 'Correct expense' : 'Add an expense'}
      size="lg"
      footer={
        <>
          {e ? (
            <Button
              variant="ghost"
              className="mr-auto text-danger"
              onClick={() => {
                setBusy(true);
                void onRemove(e.id).catch(() => {
                  setBusy(false);
                });
              }}
            >
              Remove
            </Button>
          ) : null}
          {errors.form ? <p className="text-sm text-danger">{errors.form}</p> : null}
          <Button variant="accent" size="lg" busy={busy} onClick={save}>
            {e ? 'Save' : 'Add expense'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Input
            label="Amount"
            prefix="₹"
            numeric
            value={amount}
            autoFocus
            {...(errors.amountPaise ? { error: 'Enter the amount in rupees' } : {})}
            onChange={(ev) => {
              setAmount(ev.target.value);
            }}
          />
          <Input
            label="Date"
            type="date"
            value={spentOn}
            onChange={(ev) => {
              if (ev.target.value) setSpentOn(ev.target.value);
            }}
          />
          <Select
            label="For"
            value={outletId}
            options={[
              ...(isOwner ? [{ value: '', label: 'Whole business' }] : []),
              ...outlets.map((o) => ({ value: o.id, label: o.name })),
            ]}
            onChange={(ev) => {
              setOutletId(ev.target.value);
            }}
          />
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink-2">What for</legend>
          <div className="flex flex-wrap gap-2">
            {EXPENSE_CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={category === c}
                onClick={() => {
                  setCategory(c);
                }}
                className={cx(
                  'h-10 rounded-full border px-3.5 text-sm font-medium',
                  category === c
                    ? 'border-ink bg-ink text-canvas'
                    : 'border-line-strong bg-surface',
                )}
              >
                {c}
              </button>
            ))}
          </div>
          {errors.category ? <p className="text-sm text-danger">{errors.category}</p> : null}
        </fieldset>
        <Segmented
          label="Paid by"
          value={paidVia}
          options={PAID_VIA.map((p) => ({ value: p, label: PAID_LABEL[p] }))}
          onChange={setPaidVia}
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Paid to (optional)"
            placeholder="e.g. Sanchi Dairy"
            maxLength={80}
            value={vendor}
            onChange={(ev) => {
              setVendor(ev.target.value);
            }}
          />
          <Input
            label="Note (optional)"
            placeholder="e.g. 40 L milk, bill no. 2231"
            maxLength={300}
            value={note}
            onChange={(ev) => {
              setNote(ev.target.value);
            }}
          />
        </div>
      </div>
    </DialogContent>
  );
}
