import { checkPinOffline } from '@repo/db';
import { DISCOUNT_LIMIT_BP, type Approver as CartApprover } from '@repo/pos-core';
import { Avatar, cx, Dialog, DialogContent, formatINR, NumberPad } from '@repo/ui';
import { useState } from 'react';
import type { Approver } from './VoidDialog.tsx';

/**
 * A discount above the cashier's limit: a manager at this outlet types their PIN (checked on the
 * device, so it works offline). The server checks the approver again when the bill syncs.
 */
export function ApproveDiscountDialog({
  open,
  discountPaise,
  itemTotalPaise,
  approvers,
  onClose,
  onApproved,
}: {
  open: boolean;
  discountPaise: number;
  itemTotalPaise: number;
  approvers: Approver[];
  onClose: () => void;
  onApproved: (approver: CartApprover) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? (
        <DialogContent
          title="A manager needs to approve this discount"
          description={`${formatINR(discountPaise)} off ${formatINR(itemTotalPaise)} is more than the ${String(DISCOUNT_LIMIT_BP / 100)}% a cashier can give.`}
          size="lg"
        >
          <ApproveBody approvers={approvers} onApproved={onApproved} />
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

/** Pick the manager approving, then their PIN (checked on this device). */
export function ApproveBody({
  approvers,
  onApproved,
  noManager,
}: {
  approvers: Approver[];
  onApproved: (approver: CartApprover) => void;
  /** What to say when no manager here has a PIN on this tablet. */
  noManager?: string;
}) {
  const [approver, setApprover] = useState(approvers.length === 1 ? approvers[0] : undefined);
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);

  if (approvers.length === 0) {
    return (
      <p className="rounded-md bg-warning-soft p-3 text-warning">
        {noManager ??
          `No manager at this outlet has a PIN on this tablet. Lower the discount to ${String(DISCOUNT_LIMIT_BP / 100)}% or less, or ask the owner.`}
      </p>
    );
  }

  const check = async (typed: string) => {
    if (!approver?.pinHash) return;
    setChecking(true);
    const ok = await checkPinOffline(typed, approver.pinHash);
    setChecking(false);
    if (ok) onApproved({ membershipId: approver.membershipId, name: approver.name });
    else {
      setError('Wrong PIN.');
      setPin('');
    }
  };

  return (
    <div className="grid gap-4 sm:grid-cols-[1fr_16rem]">
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink-2">Manager approving</legend>
        {approvers.map((a) => (
          <button
            key={a.membershipId}
            type="button"
            aria-pressed={approver?.membershipId === a.membershipId}
            onClick={() => {
              setApprover(a);
              setPin('');
              setError(undefined);
            }}
            className={cx(
              'flex h-14 items-center gap-3 rounded-md border px-3 text-left font-medium',
              approver?.membershipId === a.membershipId
                ? 'border-accent bg-accent-soft'
                : 'border-line-strong bg-surface',
            )}
          >
            <Avatar name={a.name} id={a.membershipId} size={36} />
            {a.name}
          </button>
        ))}
        <p role="alert" className="min-h-5 text-sm text-danger">
          {error}
        </p>
      </fieldset>
      {approver ? (
        <NumberPad
          label={`Manager PIN for ${approver.name}`}
          value={pin}
          maxLength={4}
          keepLeadingZeros
          captureKeyboard={!checking}
          onChange={(next) => {
            setPin(next);
            setError(undefined);
            if (next.length === 4) void check(next);
          }}
        />
      ) : null}
    </div>
  );
}
