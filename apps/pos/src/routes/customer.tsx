import { formatINR } from '@repo/ui';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { StampQr, usePairing } from '@repo/loyalty-console/stamp-qr';
import { QrCode } from '@repo/ui/qr';
import { watchCustomer, type CustomerState, type CustomerView } from '../customer/screen.ts';

// The customer's side of the counter: their bill as it is rung up, the UPI QR, and a thank you.
// Opened from the billing screen on the same PC. Big type: it is read from a step away.
export const Route = createFileRoute('/customer')({ component: CustomerScreen });

function CustomerScreen() {
  const [state, setState] = useState<CustomerState>();
  useEffect(() => watchCustomer(setState), []);
  // The counter's stamp QR (paired in the billing window; the same device keeps it).
  const pairing = usePairing();

  const fullScreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen().catch(() => undefined);
  };

  const view: CustomerView = state?.view ?? { kind: 'idle' };
  return (
    // A tap fills the screen, and leaves it again: there is nothing else to press here.
    <main
      onClick={fullScreen}
      className="flex h-dvh cursor-default flex-col overflow-hidden bg-canvas text-ink select-none"
    >
      {view.kind === 'idle' ? (
        <div className="grid flex-1 place-content-center gap-3 p-8">
          <p className="font-display text-[clamp(2.5rem,8vw,6rem)] leading-none font-semibold">
            {state?.shop.name ?? 'Customer screen'}
          </p>
          <p className="text-[clamp(1.25rem,2.5vw,2rem)] text-ink-2">
            {state?.shop.outlet ?? 'Open billing in the other window. Tap here for full screen.'}
          </p>
        </div>
      ) : null}
      {view.kind === 'bill' ? <Bill view={view} shop={state?.shop.name ?? ''} /> : null}
      {view.kind === 'upi' ? (
        <div className="grid flex-1 items-center justify-items-center gap-6 bg-receipt p-8 text-receipt-ink landscape:grid-cols-2">
          <div className="landscape:justify-self-end">
            <p className="text-[clamp(1.25rem,2.5vw,2rem)]">Pay {view.payeeName}</p>
            <p className="num font-display text-[clamp(3rem,9vw,7rem)] leading-none font-semibold">
              {formatINR(view.amountPaise)}
            </p>
            <p className="mt-4 text-[clamp(1.125rem,2vw,1.5rem)]">Scan with any UPI app</p>
          </div>
          <img
            src={view.image}
            alt={`UPI QR for ${formatINR(view.amountPaise)}`}
            className="aspect-square w-[min(80vw,52vh)] landscape:w-[min(42vw,80vh)] landscape:justify-self-start"
          />
        </div>
      ) : null}
      {view.kind === 'paid' ? (
        <div className="grid flex-1 place-content-center justify-items-center gap-5 p-8 text-center">
          <p className="font-display text-[clamp(2.5rem,7vw,5rem)] leading-none font-semibold">
            Thank you
          </p>
          <p className="num text-[clamp(1.25rem,3vw,2.25rem)]">
            {formatINR(view.totalPaise)} paid
            {view.changePaise > 0 ? `, ${formatINR(view.changePaise)} change` : ''}
          </p>
          <div className="mt-2 flex flex-wrap items-start justify-center gap-[6vw]">
            {view.stamp && pairing ? (
              <div className="flex flex-col items-center gap-3">
                <StampQr pairing={pairing} className="w-[min(50vw,34vh)]" />
                <p className="text-[clamp(1.125rem,2vw,1.5rem)] text-ink-2">
                  Collect your stamp: scan with your camera
                </p>
              </div>
            ) : null}
            {view.feedbackUrl ? (
              <div className="flex flex-col items-center gap-3">
                <QrCode
                  text={view.feedbackUrl}
                  label="QR to rate your visit"
                  className="aspect-square w-[min(50vw,34vh)] bg-receipt text-receipt-ink"
                />
                <p className="text-[clamp(1.125rem,2vw,1.5rem)] text-ink-2">
                  How was it? Scan to tell us
                </p>
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Bill({ view, shop }: { view: Extract<CustomerView, { kind: 'bill' }>; shop: string }) {
  const end = useRef<HTMLLIElement>(null);
  // The newest item is always in sight.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end' });
  }, [view.lines]);
  return (
    <>
      <header className="shrink-0 px-[4vw] pt-[3vh] font-display text-[clamp(1.25rem,2.5vw,2rem)] font-semibold">
        {shop}
      </header>
      <ul className="min-h-0 flex-1 overflow-hidden px-[4vw] py-[2vh]">
        {view.lines.map((l, i) => (
          <li
            key={i}
            ref={i === view.lines.length - 1 ? end : null}
            className="flex items-baseline gap-4 border-b border-line py-[1.4vh] text-[clamp(1.125rem,2.6vw,2rem)]"
          >
            <span className="num w-[2.2em] shrink-0 text-ink-2">{l.qty} ×</span>
            <span className="min-w-0 flex-1">
              {l.name}
              {l.detail ? <span className="ml-3 text-[0.75em] text-ink-2">{l.detail}</span> : null}
            </span>
            <span className="num">{formatINR(l.amountPaise)}</span>
          </li>
        ))}
      </ul>
      <footer className="shrink-0 bg-ink px-[4vw] py-[2.5vh] text-canvas">
        {view.discountPaise > 0 ? (
          <p className="flex justify-between text-[clamp(1.125rem,2.2vw,1.75rem)] text-canvas/80">
            <span>Discount</span>
            <span className="num">−{formatINR(view.discountPaise)}</span>
          </p>
        ) : null}
        <p className="flex items-baseline justify-between">
          <span className="text-[clamp(1.25rem,2.6vw,2rem)]">Total</span>
          <span className="num font-display text-[clamp(2.5rem,7vw,5rem)] leading-none font-semibold">
            {formatINR(view.totalPaise)}
          </span>
        </p>
      </footer>
    </>
  );
}
