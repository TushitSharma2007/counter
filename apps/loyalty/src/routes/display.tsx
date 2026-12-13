import { brand } from '@repo/config/brand';
import {
  forgetPairing,
  savePairing,
  StampQr,
  usePairing,
  type QrPairing,
} from '@repo/loyalty-console/stamp-qr';
import { createFileRoute } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { api, problem } from '../lib/api.ts';

// The counter display (LOYALTY_SPEC §2, §5.2): a spare phone or tablet facing the customer,
// paired once with the code from the loyalty settings. It shows the stamp QR, a new code every
// 30 seconds made right here; nothing is fetched while it runs, so it keeps going offline too.
export const Route = createFileRoute('/display')({ component: DisplayPage });

type PairReply =
  (Omit<QrPairing, 'offsetMs'> & { serverTime: number }) | { error: string; message: string };

function DisplayPage() {
  const pairing = usePairing();
  return pairing ? <Showing pairing={pairing} /> : <Pair />;
}

function Pair() {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 bg-canvas px-5 py-10 text-ink">
      <div>
        <p className="font-display text-lg font-semibold">{brand.loyalty.name}</p>
        <h1 className="mt-2 font-display text-2xl font-semibold">Pair this screen</h1>
        <p className="mt-1 text-ink-2">
          It will show the stamp QR to customers. Get a code from the loyalty settings: add a QR
          screen, then Pair a device.
        </p>
      </div>
      <form
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          api
            .fn<PairReply>('loyalty-stamp', { action: 'pair', code })
            .then((r) => {
              if ('error' in r) {
                setError(r.message);
                setBusy(false);
                return;
              }
              savePairing(r);
            })
            .catch((err: unknown) => {
              setError(problem(err));
              setBusy(false);
            });
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Pairing code</span>
          <input
            className="num min-h-14 rounded-md border border-line-strong bg-surface px-3 text-2xl tracking-[0.2em] uppercase"
            autoComplete="off"
            autoCapitalize="characters"
            maxLength={8}
            value={code}
            onChange={(e) => {
              setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
            }}
          />
        </label>
        {error ? (
          <p role="alert" className="text-danger">
            {error}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={code.length !== 8 || busy}
          className="min-h-14 rounded-md bg-accent px-5 text-lg font-medium text-on-accent disabled:opacity-50"
        >
          {busy ? 'Pairing…' : 'Pair'}
        </button>
      </form>
    </main>
  );
}

function Showing({ pairing }: { pairing: QrPairing }) {
  // Keep the screen awake while it faces the customer.
  useEffect(() => {
    let lock: WakeLockSentinel | undefined;
    const take = () => {
      if (document.visibilityState !== 'visible') return;
      void navigator.wakeLock
        .request('screen')
        .then((l) => {
          lock = l;
        })
        .catch(() => undefined);
    };
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      document.removeEventListener('visibilitychange', take);
      void lock?.release();
    };
  }, []);

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-canvas px-6 py-8 text-center text-ink">
      <div>
        <p className="font-display text-[clamp(1.75rem,6vw,3rem)] leading-tight font-semibold">
          {pairing.merchant}
        </p>
        <p className="text-[clamp(1rem,3vw,1.5rem)] text-ink-2">{pairing.outlet}</p>
      </div>
      <StampQr pairing={pairing} className="w-[min(80vw,60vh)]" />
      <div className="flex flex-col gap-1">
        <p className="text-[clamp(1.25rem,4vw,2rem)] font-semibold">Collect your stamp</p>
        <p className="text-[clamp(1rem,3vw,1.5rem)] text-ink-2">Scan with your phone camera</p>
      </div>
      <button
        type="button"
        className="mt-4 min-h-12 px-4 text-sm text-ink-2 underline underline-offset-4"
        onClick={() => {
          if (window.confirm('Stop showing the stamp QR on this screen?')) forgetPairing();
        }}
      >
        Stop showing it here
      </button>
    </main>
  );
}
