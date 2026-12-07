import type { Approver as CartApprover } from '@repo/pos-core';
import { Button, cx, Dialog, DialogContent, formatINR, Icon, Input } from '@repo/ui';
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { ApproveBody } from './ApproveDiscountDialog.tsx';
import type { Approver } from './VoidDialog.tsx';

export type KitchenChange =
  | { kind: 'line'; key: string; name: string; sentQty: number }
  /** refundPaise: advance taken for the order, given back in cash when it's cancelled. */
  | { kind: 'order'; label: string; refundPaise?: number; sent?: boolean };

const LINE_REASONS = ['Customer changed mind', 'Wrong item', 'Out of stock', 'Made wrong'];
const ORDER_REASONS = ['Customer left', 'Customer cancelled', 'Wrong order', 'Duplicate order'];

/**
 * Taking sent items off a kitchen ticket, or cancelling a running order: always with a reason;
 * once the kitchen has made it, a manager approves with their PIN (the owner on their own phone
 * approves as themselves).
 */
export function KitchenChangeDialog({
  change,
  needsApproval,
  approvers,
  self,
  onClose,
  onConfirm,
}: {
  change: KitchenChange | undefined;
  needsApproval: boolean;
  approvers: Approver[];
  self?: Approver;
  onClose: () => void;
  onConfirm: (v: { qty: number; reason: string; approvedBy?: CartApprover }) => void;
}) {
  return (
    <Dialog
      open={change !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {change ? (
        <Body
          key={change.kind === 'line' ? change.key : 'order'}
          change={change}
          needsApproval={needsApproval}
          approvers={approvers}
          {...(self ? { self } : {})}
          onClose={onClose}
          onConfirm={onConfirm}
        />
      ) : null}
    </Dialog>
  );
}

function Body({
  change,
  needsApproval,
  approvers,
  self,
  onClose,
  onConfirm,
}: {
  change: KitchenChange;
  needsApproval: boolean;
  approvers: Approver[];
  self?: Approver;
  onClose: () => void;
  onConfirm: (v: { qty: number; reason: string; approvedBy?: CartApprover }) => void;
}) {
  const [qty, setQty] = useState(1);
  const [reason, setReason] = useState('');
  const reasons = change.kind === 'line' ? LINE_REASONS : ORDER_REASONS;
  const reasonOk = reason.trim().length >= 3;
  const max = change.kind === 'line' ? change.sentQty : 1;
  const askManager = needsApproval && !self;
  const confirm = (approvedBy?: CartApprover) => {
    if (!reasonOk) return;
    onConfirm({
      qty,
      reason: reason.trim(),
      ...(approvedBy ? { approvedBy } : self && needsApproval ? { approvedBy: self } : {}),
    });
  };

  return (
    <DialogContent
      title={
        change.kind === 'line'
          ? `Take ${change.name} off the kitchen ticket?`
          : `Cancel ${change.label}?`
      }
      description={
        needsApproval
          ? 'The kitchen has already made this. A manager needs to approve.'
          : change.kind === 'order' && !change.sent
            ? 'Nothing has gone to the kitchen yet.'
            : 'The kitchen gets a slip saying what to stop making.'
      }
      size="lg"
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Keep it
          </Button>
          {askManager ? null : (
            <Button
              variant="danger"
              size="lg"
              disabled={!reasonOk}
              onClick={() => {
                confirm();
              }}
            >
              {change.kind === 'line' ? `Take off ${String(qty)}` : 'Cancel order'}
            </Button>
          )}
        </>
      }
    >
      {change.kind === 'line' && max > 1 ? (
        <div className="flex items-center gap-4">
          <span className="text-sm font-medium text-ink-2">How many</span>
          <button
            type="button"
            aria-label="One fewer"
            disabled={qty <= 1}
            onClick={() => {
              setQty(qty - 1);
            }}
            className="grid size-12 place-items-center rounded-md border border-line-strong disabled:opacity-40"
          >
            <Icon icon={Minus} size={18} />
          </button>
          <span className="num w-8 text-center text-lg font-semibold">{qty}</span>
          <button
            type="button"
            aria-label="One more"
            disabled={qty >= max}
            onClick={() => {
              setQty(qty + 1);
            }}
            className="grid size-12 place-items-center rounded-md border border-line-strong disabled:opacity-40"
          >
            <Icon icon={Plus} size={18} />
          </button>
          <span className="text-sm text-ink-2">of {max} sent</span>
        </div>
      ) : null}

      {change.kind === 'order' && change.refundPaise ? (
        <p className="rounded-md bg-warning-soft p-4 text-base">
          Give back the advance of <strong className="num">{formatINR(change.refundPaise)}</strong>{' '}
          in cash. It is taken out of this drawer.
        </p>
      ) : null}
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1.5 text-sm font-medium text-ink-2">Why?</legend>
        <div className="flex flex-wrap gap-2">
          {reasons.map((r) => (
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
          value={reasons.includes(reason) ? '' : reason}
          onChange={(e) => {
            setReason(e.target.value);
          }}
        />
      </fieldset>

      {askManager ? (
        reasonOk ? (
          <ApproveBody
            approvers={approvers}
            noManager="No manager at this outlet has a PIN on this tablet. The owner can do this from their own phone."
            onApproved={(approver) => {
              confirm(approver);
            }}
          />
        ) : (
          <p className="text-sm text-ink-2">
            Pick or type a reason, then a manager types their PIN.
          </p>
        )
      ) : null}
    </DialogContent>
  );
}
