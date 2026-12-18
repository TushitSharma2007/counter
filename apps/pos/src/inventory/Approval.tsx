import { approveStockOrder, type StockOrder } from '@repo/db';
import { Button, Dialog, DialogContent, Input, StatusPill, toast } from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const problem = (e: unknown) =>
  e instanceof Error ? e.message : 'Couldn’t save. Check your connection.';

export function AwaitingPill() {
  return (
    <StatusPill tone="warning" className="!h-6">
      Waiting for approval
    </StatusPill>
  );
}

/** The owner approves a stock order or turns it down with a reason; others are told it waits. */
export function ApprovalButtons({
  order,
  isOwner,
  onDone,
}: {
  order: Pick<StockOrder, 'id' | 'number'>;
  isOwner: boolean;
  onDone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState('');
  if (!isOwner)
    return <p className="self-center text-sm text-ink-2">Waiting for the owner&rsquo;s approval</p>;
  const decide = async (approve: boolean) => {
    setBusy(true);
    try {
      await approveStockOrder(db, order.id, approve, approve ? undefined : reason.trim());
      toast({
        title: approve
          ? `Order ${String(order.number)} approved`
          : `Order ${String(order.number)} turned down`,
        tone: 'success',
      });
      setDeclining(false);
      onDone();
    } catch (e) {
      toast({ title: problem(e), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button variant="accent" busy={busy && !declining} onClick={() => void decide(true)}>
        Approve
      </Button>
      <Button
        variant="secondary"
        onClick={() => {
          setDeclining(true);
        }}
      >
        Turn down
      </Button>
      <Dialog open={declining} onOpenChange={setDeclining}>
        {declining ? (
          <DialogContent
            title={`Turn down order ${String(order.number)}?`}
            description="It is cancelled, and whoever placed it sees why."
            footer={
              <Button variant="accent" size="lg" busy={busy} onClick={() => void decide(false)}>
                Turn it down
              </Button>
            }
          >
            <Input
              label="Why (optional)"
              placeholder="e.g. Enough milk at the outlet already"
              maxLength={200}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
