import { effectivePayments, type StoredBill } from '@repo/db';
import { uuidv7, type OrderPayment } from '@repo/pos-core';
import { Button, cx, Dialog, DialogContent, formatINR, Input, Segmented } from '@repo/ui';
import { useState } from 'react';
import { ApproveBody } from './ApproveDiscountDialog.tsx';
import type { Approver } from './VoidDialog.tsx';

export type Mode = 'cash' | 'upi' | 'card' | 'due' | 'split';
const LABEL: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  due: 'On due',
  split: 'Cash + UPI',
  advance: 'Advance',
  online: 'Online',
};
const REASONS = [
  'Wrong mode tapped',
  'Paid by UPI, not cash',
  'Paid by cash, not UPI',
  'Paid part cash, part UPI',
  'Due paid now',
  'Will pay later',
];

export interface PaymentChangeRequest {
  payments: OrderPayment[];
  /** Put on due a bill billed with no number: who it is on. */
  customer?: { phone: string; name: string };
  reason: string;
  approvedBy: string;
  approvedByName: string;
}

/** A paid bill's payment mode corrected, with a reason and a manager's approval. */
export function ChangePaymentDialog({
  bill,
  approvers,
  self,
  initialMode,
  onClose,
  onChange,
}: {
  bill: StoredBill | undefined;
  /** Opens on this mode: Put on due opens on On due. */
  initialMode?: Mode;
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
          {...(initialMode ? { initialMode } : {})}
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
  initialMode,
  onClose,
  onChange,
}: {
  bill: StoredBill;
  approvers: Approver[];
  self?: Approver;
  initialMode?: Mode;
  onClose: () => void;
  onChange: (change: PaymentChangeRequest) => void;
}) {
  const now = effectivePayments(bill);
  const total = bill.payload.totals.totalPaise;
  const modes: { value: Mode; label: string }[] = [
    { value: 'cash', label: 'Cash' },
    { value: 'upi', label: 'UPI' },
    { value: 'card', label: 'Card' },
    { value: 'due', label: 'On due' },
    { value: 'split', label: 'Cash + UPI' },
  ];
  const single = now.length === 1 ? now[0]?.mode : undefined;
  const [mode, setMode] = useState<Mode>(initialMode ?? (single === 'cash' ? 'upi' : 'cash'));
  const [reason, setReason] = useState(initialMode === 'due' ? 'Will pay later' : '');
  // A bill billed with no number needs one to go on due: dues are kept by the customer's number.
  const askCustomer = mode === 'due' && !bill.payload.customerPhone;
  const [phone, setPhone] = useState('');
  const [name, setName] = useState('');
  const customerOk = !askCustomer || (/^[6-9]\d{9}$/.test(phone) && name.trim().length > 0);
  const [cash, setCash] = useState('');
  const cashPaise = cash ? Math.round(Number(cash) * 100) : 0;
  const splitOk = mode !== 'split' || (cashPaise > 0 && cashPaise < total);
  const reasonOk = reason.trim().length >= 3;
  const same = single === mode;
  const ready = reasonOk && !same && customerOk && splitOk;

  const done = (approver: { membershipId: string; name: string }) => {
    if (!ready) return;
    onChange({
      payments:
        mode === 'split'
          ? [
              { id: uuidv7(), mode: 'cash', amountPaise: cashPaise, tenderedPaise: null },
              { id: uuidv7(), mode: 'upi', amountPaise: total - cashPaise, tenderedPaise: null },
            ]
          : [{ id: uuidv7(), mode, amountPaise: total, tenderedPaise: null }],
      ...(askCustomer ? { customer: { phone, name: name.trim() } } : {}),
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
              disabled={!ready}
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
      {mode === 'split' ? (
        <div className="flex items-end gap-3">
          <Input
            label="Cash"
            numeric
            prefix="₹"
            value={cash}
            onChange={(e) => {
              setCash(e.target.value.replace(/[^\d]/g, '').slice(0, 7));
            }}
            className="flex-1"
            {...(cash && !splitOk ? { error: `Less than ${formatINR(total)}` } : {})}
          />
          <p className="flex-1 pb-3">
            <span className="block text-sm text-ink-2">UPI</span>
            <span className="num font-semibold">{formatINR(Math.max(0, total - cashPaise))}</span>
          </p>
        </div>
      ) : null}
      {same ? <p className="text-sm text-ink-2">That&rsquo;s how it was paid already.</p> : null}
      {askCustomer ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium text-ink-2">
            Who will pay it? Dues are kept by their number.
          </legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Customer name"
              value={name}
              maxLength={80}
              onChange={(e) => {
                setName(e.target.value);
              }}
            />
            <Input
              label="Mobile number"
              prefix="+91"
              numeric
              inputMode="numeric"
              value={phone}
              maxLength={10}
              onChange={(e) => {
                setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
              }}
              {...(phone.length > 0 && !/^[6-9]\d{9}$/.test(phone)
                ? { error: 'A 10-digit mobile number' }
                : {})}
            />
          </div>
        </fieldset>
      ) : null}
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
      {self ? null : ready ? (
        <ApproveBody
          approvers={approvers}
          noManager="No manager at this outlet has a PIN on this tablet. The owner can change it from their own phone."
          onApproved={done}
        />
      ) : (
        <p className="text-sm text-ink-2">
          {askCustomer && !customerOk
            ? 'Give the customer’s name and number, a reason, then a manager types their PIN.'
            : mode === 'split' && !splitOk
              ? 'Type how much was cash, pick a reason, then a manager types their PIN.'
              : 'Pick or type a reason, then a manager types their PIN.'}
        </p>
      )}
    </DialogContent>
  );
}
