import { decideStamp, redeemReward, type Redeemed, type WaitingStamp } from '@repo/db';
import { Button, Input, Sheet, SheetContent, toast } from '@repo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** The counter's loyalty desk: approve stamps customers asked for, and take reward codes. */
export function StampsSheet({
  open,
  orgId,
  outletId,
  waiting,
  failed,
  onReward,
  onClose,
}: {
  open: boolean;
  orgId: string;
  outletId: string;
  waiting: WaitingStamp[];
  failed: boolean;
  /** A code was taken: put the free item on the bill. True when it went on. */
  onReward: (r: Redeemed) => boolean;
  onClose: () => void;
}) {
  const client = useQueryClient();
  const [busy, setBusy] = useState<string>();
  const [code, setCode] = useState('');
  const [redeeming, setRedeeming] = useState(false);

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
      toast({
        title: e instanceof Error ? e.message : 'Couldn’t decide that stamp.',
        tone: 'danger',
      });
    } finally {
      setBusy(undefined);
      void client.invalidateQueries({ queryKey: ['stamp-queue', orgId] });
    }
  };

  const redeem = async () => {
    setRedeeming(true);
    try {
      const r = await redeemReward(db, { orgId, outletId, code });
      const onBill = onReward(r);
      toast({
        title: onBill ? `${r.title} is on the bill at ₹0` : `${r.title}: give it now`,
        ...(r.customer ? { description: `For ${r.customer}` } : {}),
        tone: 'success',
      });
      setCode('');
      if (onBill) onClose();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Couldn’t use that code.', tone: 'danger' });
    } finally {
      setRedeeming(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent side="right" title="Loyalty stamps" description="Approve stamps, use rewards">
        <div className="flex flex-col gap-6">
          <section aria-labelledby="waiting" className="flex flex-col">
            <h3 id="waiting" className="mb-2 font-semibold">
              Waiting for you
            </h3>
            {failed ? (
              <p className="text-ink-2">
                Can’t see stamps right now. Check the internet, or sign in again with your PIN.
              </p>
            ) : waiting.length === 0 ? (
              <p className="text-ink-2">
                No one is waiting. When a customer taps the stamp, they show here.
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
                        +91 {s.phone} · {s.stamps} {s.stamps === 1 ? 'stamp' : 'stamps'} ·{' '}
                        {time.format(new Date(s.createdAt))}
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        variant="ghost"
                        size="lg"
                        disabled={busy !== undefined}
                        onClick={() => void decide(s, false)}
                      >
                        No
                      </Button>
                      <Button
                        variant="accent"
                        size="lg"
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

          <form
            className="flex flex-col gap-3 border-t border-line pt-5"
            onSubmit={(e) => {
              e.preventDefault();
              void redeem();
            }}
          >
            <h3 className="font-semibold">Use a reward</h3>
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
            <Button type="submit" size="lg" busy={redeeming} disabled={code.length !== 6}>
              Use reward
            </Button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
}
