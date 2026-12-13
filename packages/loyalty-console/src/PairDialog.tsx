import { brand } from '@repo/config/brand';
import { makeDisplayCode, type StampPoint } from '@repo/db';
import { Dialog, DialogContent } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useDb } from './context.tsx';

/** A code to type on the device that will show this QR screen (10 minutes, once). */
export function PairDialog({
  point,
  onClose,
}: {
  point: StampPoint | undefined;
  onClose: () => void;
}) {
  const db = useDb();
  const code = useQuery({
    queryKey: ['loyalty-display-code', point?.id],
    enabled: point !== undefined,
    // A fresh code every time the dialog opens; never reused from cache.
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
    queryFn: () => makeDisplayCode(db, point?.id ?? ''),
  });
  const host = brand.stampLinkOrigin.replace(/^https?:\/\//, '');

  return (
    <Dialog
      open={point !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {point ? (
        <DialogContent title={`Pair “${point.label}”`} description="Once per device" size="lg">
          <div className="flex flex-col gap-5">
            {code.data ? (
              <p
                className="num font-display text-3xl font-semibold tracking-[0.2em]"
                aria-label={`Pairing code ${code.data.code.split('').join(' ')}`}
              >
                {code.data.code}
              </p>
            ) : (
              <p role={code.isError ? 'alert' : undefined} className="text-ink-2">
                {code.isError
                  ? code.error instanceof Error
                    ? code.error.message
                    : 'Couldn’t make a code.'
                  : 'Making a code…'}
              </p>
            )}
            <div className="flex flex-col gap-3">
              <p className="font-medium">Type it on the device that will show the QR:</p>
              <ul className="flex list-disc flex-col gap-2 pl-5">
                <li>
                  <strong>A Counter billing screen:</strong> tap your name at the top, then{' '}
                  <strong>Stamp QR</strong>. The QR then shows after every bill paid, and on the
                  customer screen.
                </li>
                <li>
                  <strong>A spare phone or tablet</strong> facing the customer: open{' '}
                  <span className="num font-medium">{host}/display</span> in its browser.
                </li>
              </ul>
              <p className="text-sm text-ink-2">
                The code works once, for 10 minutes. Pairing another device stops the old one.
              </p>
            </div>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
