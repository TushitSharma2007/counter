import {
  decideStamp,
  fetchStampQueue,
  redeemReward,
  watchStampQueue,
  type WaitingStamp,
} from '@repo/db';
import { Button, Input, Select, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { failure, useDb } from './context.tsx';
import type { ConsoleOutlet } from './LoyaltySettings.tsx';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** The console's counter: stamps waiting to be approved (live), and reward codes to use. */
export function Desk({ orgId, outlets }: { orgId: string; outlets: ConsoleOutlet[] }) {
  const db = useDb();
  const client = useQueryClient();
  const queue = useQuery({
    queryKey: ['stamp-queue', orgId],
    queryFn: () => fetchStampQueue(db, orgId),
    refetchInterval: 60_000,
  });
  useEffect(
    () =>
      watchStampQueue(db, orgId, () => {
        void client.invalidateQueries({ queryKey: ['stamp-queue', orgId] });
      }),
    [db, orgId, client],
  );
  const [busy, setBusy] = useState<string>();

  const decide = async (s: WaitingStamp, approve: boolean) => {
    setBusy(s.id);
    try {
      const r = await decideStamp(db, s.id, approve);
      if (!approve) toast({ title: `${s.name}: no stamp` });
      else if (r.status === 'approved') {
        toast({
          title: `${s.name}: stamped`,
          ...(r.rewards?.length ? { description: `Unlocked ${r.rewards.join(', ')}` } : {}),
          tone: 'success',
        });
      } else toast({ title: `${s.name}: not stamped`, description: r.message ?? '' });
    } catch (e) {
      toast({ title: failure(e, 'Couldn’t decide that stamp.'), tone: 'danger' });
    } finally {
      setBusy(undefined);
      void client.invalidateQueries({ queryKey: ['stamp-queue', orgId] });
    }
  };

  const waiting = queue.data ?? [];
  return (
    <div className="flex flex-col gap-10">
      <section aria-labelledby="waiting" className="flex flex-col gap-2">
        <h2 id="waiting" className="text-xl font-semibold">
          Stamps waiting
          {waiting.length > 0 ? (
            <span className="num ml-2 text-ink-2">{waiting.length}</span>
          ) : null}
        </h2>
        {queue.isError ? (
          <p className="text-ink-2">Can’t see stamps right now. Check the internet.</p>
        ) : waiting.length === 0 ? (
          <p className="text-ink-2">
            No one is waiting. When the card needs the counter to approve, customers who tap or scan
            show here at once.
          </p>
        ) : (
          <ul className="flex flex-col">
            {waiting.map((s) => (
              <li
                key={s.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-line py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{s.name}</p>
                  <p className="num text-sm text-ink-2">
                    +91 {s.phone} · {s.outletName} · {s.stamps}{' '}
                    {s.stamps === 1 ? 'stamp' : 'stamps'} · {time.format(new Date(s.createdAt))}
                  </p>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="ghost"
                    size="lg"
                    className="min-h-14"
                    disabled={busy !== undefined}
                    onClick={() => void decide(s, false)}
                  >
                    No
                  </Button>
                  <Button
                    variant="accent"
                    size="lg"
                    className="min-h-14"
                    busy={busy === s.id}
                    disabled={busy !== undefined && busy !== s.id}
                    onClick={() => void decide(s, true)}
                  >
                    Stamp
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
      <Redeem orgId={orgId} outlets={outlets} />
    </div>
  );
}

/** A customer shows their reward code: it is used once, at the outlet whose card earned it. */
function Redeem({ orgId, outlets }: { orgId: string; outlets: ConsoleOutlet[] }) {
  const db = useDb();
  const client = useQueryClient();
  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [given, setGiven] = useState<{ title: string; customer: string | null }>();

  const redeem = async () => {
    setBusy(true);
    setGiven(undefined);
    try {
      const r = await redeemReward(db, { orgId, outletId, code });
      setGiven({ title: r.title, customer: r.customer });
      setCode('');
      void client.invalidateQueries({ queryKey: ['loyalty-rewards'] });
    } catch (e) {
      toast({ title: failure(e, 'Couldn’t use that code.'), tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      aria-labelledby="redeem"
      className="flex max-w-md flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        void redeem();
      }}
    >
      <h2 id="redeem" className="text-xl font-semibold">
        Use a reward
      </h2>
      {outlets.length > 1 ? (
        <Select
          label="At"
          value={outletId}
          options={outlets.map((o) => ({ value: o.id, label: o.name }))}
          onChange={(e) => {
            setOutletId(e.target.value);
          }}
        />
      ) : null}
      <Input
        label="Code on the customer’s card"
        value={code}
        maxLength={6}
        autoCapitalize="characters"
        autoComplete="off"
        onChange={(e) => {
          setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
        }}
      />
      <Button type="submit" size="lg" busy={busy} disabled={code.length !== 6 || !outletId}>
        Use reward
      </Button>
      {given ? (
        <p role="status" className="font-medium text-success">
          {given.title}: give it now{given.customer ? `, for ${given.customer}` : ''}.
        </p>
      ) : null}
    </form>
  );
}
