import { addPlatformPayout, fetchPlatformReport, type ManagedOutlet } from '@repo/db';
import { CHANNEL_LABEL, CHANNELS, type Channel } from '@repo/pos-core';
import {
  Button,
  Dialog,
  DialogContent,
  formatINR,
  Input,
  parseRupees,
  Segmented,
  Select,
  toast,
} from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';

export interface PayoutDraft {
  outletId: string;
  platform: Channel;
  from: string;
  to: string;
}

/** What Zomato or Swiggy paid, for which days of orders. */
export function PayoutDialog({
  draft,
  outlets,
  today,
  onClose,
  onSaved,
}: {
  draft: PayoutDraft | undefined;
  outlets: ManagedOutlet[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={draft !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {draft ? (
        <PayoutBody draft={draft} outlets={outlets} today={today} onSaved={onSaved} />
      ) : null}
    </Dialog>
  );
}

function PayoutBody({
  draft,
  outlets,
  today,
  onSaved,
}: {
  draft: PayoutDraft;
  outlets: ManagedOutlet[];
  today: string;
  onSaved: () => void;
}) {
  const [p, setP] = useState(draft);
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  const [busy, setBusy] = useState(false);
  const orgId = outlets.find((o) => o.id === p.outletId)?.orgId ?? '';
  const daysOk = p.from !== '' && p.to >= p.from;
  const sold = useQuery({
    queryKey: ['platform-report', 'payout', p],
    enabled: orgId !== '' && daysOk,
    queryFn: () => fetchPlatformReport(db, { orgId, outletId: p.outletId, from: p.from, to: p.to }),
  });
  const s = sold.data?.platforms.find((x) => x.platform === p.platform);
  const amount = parseRupees(received);
  const name = CHANNEL_LABEL[p.platform];

  let found = 'Counting orders…';
  if (!daysOk) found = 'Pick the days this payout is for.';
  else if (sold.isError) found = 'Couldn’t count the orders. You can still save the payout.';
  else if (sold.data && !s) found = `No ${name} orders billed on these days.`;
  else if (s) {
    const count = `${String(s.orders)} ${s.orders === 1 ? 'order' : 'orders'}, ${formatINR(s.salesPaise)} sold.`;
    found =
      s.noRate > 0
        ? `${count} Their % isn’t set yet, so there is no amount to expect.`
        : `${count} You should get about ${formatINR(s.salesPaise - s.feePaise)}.`;
  }

  const save = async () => {
    if (amount === undefined || !daysOk || busy) return;
    setBusy(true);
    try {
      await addPlatformPayout(db, { orgId, ...p, receivedPaise: amount, reference });
      toast({ title: 'Payout added', tone: 'success' });
      onSaved();
    } catch (error) {
      const overlap =
        error !== null && typeof error === 'object' && 'code' in error && error.code === '23P01';
      toast({
        title: overlap ? 'Some of those days are already in another payout' : 'Couldn’t save it',
        description: overlap
          ? 'Check the first and last day.'
          : 'Check your connection and try again.',
        tone: 'danger',
      });
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title="Add a payout"
      description="From their settlement mail, or the partner app."
      size="lg"
      footer={
        <Button
          variant="primary"
          size="lg"
          busy={busy}
          disabled={amount === undefined || !daysOk}
          onClick={() => void save()}
        >
          Save payout
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {outlets.length > 1 ? (
          <Select
            label="Outlet"
            value={p.outletId}
            options={outlets.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(e) => {
              setP({ ...p, outletId: e.target.value });
            }}
          />
        ) : null}
        <Segmented
          label="Platform"
          size="lg"
          value={p.platform}
          options={CHANNELS.map((c) => ({ value: c, label: CHANNEL_LABEL[c] }))}
          onChange={(platform) => {
            setP({ ...p, platform });
          }}
        />
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="Orders from"
            type="date"
            value={p.from}
            max={today}
            onChange={(e) => {
              setP({ ...p, from: e.target.value });
            }}
          />
          <Input
            label="To"
            type="date"
            value={p.to}
            max={today}
            {...(p.to < p.from ? { error: 'Ends before it starts' } : {})}
            onChange={(e) => {
              setP({ ...p, to: e.target.value });
            }}
          />
        </div>
        <p className="text-sm text-ink-2" aria-live="polite">
          {found}
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Received in the bank"
            prefix="₹"
            inputMode="decimal"
            value={received}
            onChange={(e) => {
              setReceived(e.target.value);
            }}
          />
          <Input
            label="Reference (optional)"
            placeholder="UTR number"
            maxLength={60}
            value={reference}
            onChange={(e) => {
              setReference(e.target.value);
            }}
          />
        </div>
      </div>
    </DialogContent>
  );
}
