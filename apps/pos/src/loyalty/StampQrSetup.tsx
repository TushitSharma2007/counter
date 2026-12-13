import { pairDisplay } from '@repo/db';
import { forgetPairing, savePairing, usePairing } from '@repo/loyalty-console/stamp-qr';
import { Button, Input, toast } from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';

/**
 * This counter as a loyalty QR screen (LOYALTY_SPEC §5.2): paired once with the code from
 * Loyalty card, then the QR that changes every 30 seconds shows after each bill paid and on the
 * customer screen, for phones that can't tap the NFC stamp.
 */
export function StampQrSetup({ outletId }: { outletId: string }) {
  const pairing = usePairing();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);

  const pair = async () => {
    setBusy(true);
    try {
      const paired = await pairDisplay(db, code);
      savePairing(paired);
      setCode('');
      toast({ title: `This counter shows “${paired.label}”`, tone: 'success' });
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Couldn’t pair.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="flex flex-col items-start gap-2 border-t border-line pt-5">
      <h3 className="font-semibold">Stamp QR</h3>
      {pairing ? (
        <>
          <p className="text-sm text-ink-2">
            Showing <strong className="text-ink">{pairing.label}</strong> ({pairing.outlet}) after
            each bill with the customer’s number, and on the customer screen.
          </p>
          {pairing.outletId !== outletId ? (
            <p role="alert" className="text-sm text-danger">
              This QR belongs to {pairing.outlet}, not this outlet. Stamps would go on that outlet’s
              card. Stop showing it and pair one made for this outlet.
            </p>
          ) : null}
          <Button
            size="lg"
            variant="secondary"
            onClick={() => {
              forgetPairing();
            }}
          >
            Stop showing it here
          </Button>
        </>
      ) : (
        <form
          className="flex w-full flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void pair();
          }}
        >
          <p className="text-sm text-ink-2">
            For customers whose phone can’t tap the stamp. In Loyalty card, add a QR screen and
            press Pair a device, then type its code here.
          </p>
          <Input
            label="Pairing code"
            value={code}
            maxLength={8}
            autoCapitalize="characters"
            autoComplete="off"
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
            }}
          />
          <Button type="submit" size="lg" busy={busy} disabled={code.length !== 8}>
            Pair this counter
          </Button>
        </form>
      )}
    </section>
  );
}
