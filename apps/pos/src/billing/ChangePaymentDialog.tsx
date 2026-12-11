import { effectivePayments, type StoredBill } from '@repo/db';
import { uuidv7, type OrderPayment } from '@repo/pos-core';
import { Button, cx, Dialog, DialogContent, formatINR, Input, Segmented } from '@repo/ui';
import { useState } from 'react';
import { ApproveBody } from './ApproveDiscountDialog.tsx';
import type { Approver } from './VoidDialog.tsx';

type Mode = 'cash' | 'upi' | 'card' | 'due';
const LABEL: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  due: 'On due',
  advance: 'Advance',
  online: 'Online',
};
const REASONS = [
  'Wrong mode tapped',
  'Paid by UPI, not cash',
  'Paid by cash, not UPI',
  'Due paid now',
];

export interface PaymentChangeRequest {
  payments: OrderPayment[];
  reason: string;
  approvedBy: string;
  approvedByName: string;
}

/** A paid bill's payment mode corrected, with a reason and a manager's approval. */
export function ChangePaymentDialog({
  bill,
  approvers,
  self,
  onClose,
  onChange,
}: {
  bill: StoredBill | undefined;
  approvers: Approver[];
  self?: Approver;
  onClose: () => void;
  onChange: (change: PaymentChangeRequest) => void;
}) {
  return (
    <Dialog
      open={bill !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {bill ? (
        <ChangeBody
          key={bill.id}
          bill={bill}
          approvers={approvers}
          {...(self ? { self } : {})}
          onClose={onClose}
          onChange={onChange}
        />
      ) : null}
    </Dialog>
  );
}

function ChangeBody({
  bill,
  approvers,
  self,
  onClose,
  onChange,
}: {
  bill: StoredBill;
  approvers: Approver[];
  self?: Approver;
  onClose: () => void;
  onChange: (change: PaymentChangeRequest) => void;
}) {
  const now = effectivePayments(bill);
  const total = bill.payload.totals.totalPaise;
  const modes: { value: Mode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    ...(bill.payload.customerPhone ? [{ value: 'due' as const, label: 'On due' }] : []),
  ];
  const single = now.length === 1 ? now[0]?.mode : undefined;
  const [mode, setMode] = useState<Mode>(single === 'cash' ? 'upi' : 'cash');
  const [reason, setReason] = useState('');
  const reasonOk = reason.trim().length >= 3;
  const same = single === mode;

  const done = (approver: { membershipId: string; name: string }) => {
    if (!reasonOk || same) return;
    onChange({
      payments: [{ id: uuidv7(), mode, amountPaise: total, tenderedPaise: null }],
      reason: reason.trim(),
      approvedBy: approver.membershipId,
      approvedByName: approver.name,
    });
  };

  return (
    <DialogContent
      title={`Change payment on ${bill.payload.billNumber}?`}
      description={`Now: ${now.map((p) => `${LABEL[p.mode] ?? p.mode} ${formatINR(p.amountPaise)}`).join(' + ')}. The change is kept in the audit log.`}
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          {self ? (
            <Button
              variant="primary"
              size="lg"
              disabled={!reasonOk || same}
              onClick={() => {
                done(self);
              }}
            >
              Change to {LABEL[mode]}
            </Button>
          ) : null}
        </>
      }
    >
      <Segmented
        label={`All ${formatINR(total)} paid by`}
        size="lg"
        value={mode}
        options={modes}
        onChange={setMode}
      />
      {same ? <p className="text-sm text-ink-2">That&rsquo;s how it was paid already.</p> : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink-2">Why?</legend>
        <div className="flex flex-wrap gap-2">
          {REASONS.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={reason === r}
              onClick={() => {
                setReason(r);
              }}
              className={cx(
                'h-11 rounded-full border px-4 text-sm font-medium',
                reason === r ? 'border-ink bg-ink text-canvas' : 'border-line-strong bg-surface',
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
          value={REASONS.includes(reason) ? '' : reason}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </fieldset>
      {self ? null : reasonOk && !same ? (
        <ApproveBody
          approvers={approvers}
          noManager="No manager at this outlet has a PIN on this tablet. The owner can change it from their own phone."
          onApproved={done}
        />
      ) : (
        <p className="text-sm text-ink-2">Pick or type a reason, then a manager types their PIN.</p>
      )}
    </DialogContent>
  );
}
