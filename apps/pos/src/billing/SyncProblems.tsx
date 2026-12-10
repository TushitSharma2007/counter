import { kotsOnServer, type SyncProblem } from '@repo/db';
import { Button, formatINR, toast } from '@repo/ui';
import { useEffect, useState } from 'react';
import { db } from '../lib/db.ts';
import { devicesHere, outbox } from './sync.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function title({ kind, ref }: SyncProblem): string {
  if (kind === 'bill') return `Bill ${ref}`;
  if (kind === 'void') return `Void of ${ref}`;
  if (kind === 'payment') return `Payment change on ${ref}`;
  if (kind === 'order') return ref ? `Kitchen ticket ${ref}` : 'Running order';
  if (kind === 'receipt') return 'Due or advance';
  return 'Cash drawer entry';
}

function reason(p: SyncProblem): string {
  if (!p.numberTaken) return p.error || 'The server refused it.';
  return 'Its number was already used on another phone or computer with the same login.';
}

/** What the server refused, why, and a way to sort it out. Nothing shows when all is well. */
export function SyncProblems({
  device,
  outlet,
  syncKey,
  onChanged,
}: {
  device: { id: string; code: string; secret?: string };
  outlet: { id: string; code: string };
  syncKey: string;
  onChanged: () => void;
}) {
  const [problems, setProblems] = useState<SyncProblem[]>([]);
  const [busy, setBusy] = useState(false);
  const { id, code, secret } = device;

  useEffect(() => {
    let gone = false;
    devicesHere({ deviceId: id, ...(secret ? { secret } : {}) })
      .then((ids) => outbox.problems(ids))
      .then((found) => {
        if (!gone) setProblems(found);
      })
      .catch(() => undefined);
    return () => {
      gone = true;
    };
  }, [id, secret, syncKey]);

  const fix = async (p: SyncProblem) => {
    setBusy(true);
    try {
      if (p.kind === 'bill' && p.numberTaken) {
        const bill = await outbox.renumberBill(p.id, { id, code }, outlet);
        toast({
          title: `Now bill ${bill.payload.billNumber}`,
          description: 'Reprint it if the customer needs the bill: the old number isn’t valid.',
        });
      } else if (p.kind === 'order' && p.numberTaken) {
        await outbox.renumberKots(p.id, { id, code }, await kotsOnServer(db, p.id));
      } else {
        await outbox.retry(p);
      }
      onChanged();
    } catch (error) {
      toast({
        title: 'Couldn’t do that',
        description: error instanceof Error ? error.message : 'Check the internet and try again.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  if (problems.length === 0) return null;
  return (
    <section aria-label="Needs attention" className="mb-4 border-b border-line pb-2">
      <h3 className="font-semibold text-danger">Not saved to the server</h3>
      <p className="text-sm text-ink-2">These are only on this device until they&rsquo;re sent.</p>
      <ul>
        {problems.map((p) => (
          <li
            key={`${p.kind}:${p.id}`}
            className="flex items-center gap-3 border-b border-line py-3 last:border-0"
          >
            <div className="min-w-0 flex-1">
              <p className="num font-semibold">{title(p)}</p>
              <p className="text-sm text-ink-2">
                {when.format(new Date(p.at))}
                {p.amountPaise === undefined ? '' : ` · ${formatINR(p.amountPaise)}`}
              </p>
              <p className="text-sm text-danger">{reason(p)}</p>
            </div>
            <Button
              size="lg"
              disabled={busy}
              onClick={() => void fix(p)}
              className="shrink-0 !px-3"
            >
              {p.kind === 'bill' && p.numberTaken ? 'Give a new number' : 'Try again'}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}
