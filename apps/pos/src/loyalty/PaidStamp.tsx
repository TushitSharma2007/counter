import { fetchOrderStamp } from '@repo/db';
import { StampQr, usePairing } from '@repo/loyalty-console/stamp-qr';
import { Icon } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { Check, Stamp } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

/** How long the paid screen keeps looking for the stamp. */
const LOOK_FOR_MS = 5 * 60_000;

/**
 * On the paid screen, when the bill has the customer's number and this outlet has a working
 * stamp: "Tap the stamp on their phone", then who was stamped. Shows nothing when offline or
 * when the outlet has no card, so it never gets in the way of the next bill.
 */
export function PaidStamp({ orderId, outletId }: { orderId: string; outletId: string }) {
  const [since] = useState(() => Date.now());
  // This counter shows the stamp QR too (paired under its name menu), for phones without NFC.
  const pairing = usePairing();
  const qr = pairing?.outletId === outletId ? pairing : null;
  const look = useQuery({
    queryKey: ['order-stamp', orderId],
    queryFn: () => fetchOrderStamp(db, orderId, outletId),
    retry: false,
    refetchInterval: (q) =>
      q.state.data?.stamp || q.state.data === null || Date.now() - since > LOOK_FOR_MS
        ? false
        : 2_000,
  });
  const data = look.data;
  if (!data) return null;

  if (!data.stamp) {
    return (
      <div role="status" className="flex flex-col gap-3 rounded-md bg-sunken p-3">
        <div className="flex items-start gap-3">
          <Icon icon={Stamp} size={22} className="mt-0.5 shrink-0 text-accent" />
          <div className="min-w-0 flex-1">
            <p className="font-medium">Tap the stamp on their phone</p>
            <p className="text-sm text-ink-2">
              Their number is on this bill, so the stamp lands by itself.
            </p>
          </div>
        </div>
        {qr ? (
          <div className="flex items-center gap-4 pl-[34px]">
            <StampQr pairing={qr} className="w-32 shrink-0" />
            <p className="text-sm text-ink-2">
              No NFC on their phone? Turn the screen to them and they scan this with the camera.
            </p>
          </div>
        ) : null}
      </div>
    );
  }

  const { name, stamps, reward } = data.stamp;
  return (
    <div role="status" className="flex items-start gap-3 rounded-md bg-sunken p-3">
      <Icon icon={Check} size={22} className="mt-0.5 shrink-0 text-success" />
      <div>
        <p className="font-medium">
          {name}:{' '}
          {reward ? (
            'stamped, and the card is full'
          ) : (
            <span className="num">
              stamped, {stamps} of {data.needed ?? '?'}
            </span>
          )}
        </p>
        {reward ? (
          <p className="text-sm text-ink-2">{reward} is on their card for next time.</p>
        ) : null}
      </div>
    </div>
  );
}
