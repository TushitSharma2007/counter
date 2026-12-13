import { brand } from '@repo/config/brand';
import { QR_STEP_SECONDS, qrStep, signQr } from '@repo/loyalty-core/qr';
import { QrCode } from '@repo/ui/qr';
import { useEffect, useState, useSyncExternalStore } from 'react';

// The rotating stamp QR on a paired device (LOYALTY_SPEC §5.2): a Counter billing screen, its
// customer screen, or a spare phone on the Imprint site. The pairing (with the secret that signs
// each code) is kept on this device only; a new code every 30 seconds, nothing fetched.

export interface QrPairing {
  pointId: string;
  secret: string;
  label: string;
  outletId: string;
  outlet: string;
  merchant: string;
  slug: string;
  /** Server time minus this device's clock at pairing, so a wrong clock still makes good codes. */
  offsetMs: number;
}

const KEY = 'imprint.qrScreen';
const listeners = new Set<() => void>();

function read(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): QrPairing | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<QrPairing>;
    return typeof p.pointId === 'string' && typeof p.secret === 'string' ? (p as QrPairing) : null;
  } catch {
    return null;
  }
}

/** Keep the pairing on this device (from the loyalty-stamp function's "pair" reply). */
export function savePairing(
  paired: Omit<QrPairing, 'offsetMs'> & { serverTime: number },
): QrPairing {
  const { serverTime, ...rest } = paired;
  const pairing: QrPairing = { ...rest, offsetMs: serverTime - Date.now() };
  localStorage.setItem(KEY, JSON.stringify(pairing));
  listeners.forEach((l) => {
    l();
  });
  return pairing;
}

export function forgetPairing(): void {
  localStorage.removeItem(KEY);
  listeners.forEach((l) => {
    l();
  });
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  // Another window of the same app (the customer screen) pairing or forgetting.
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) onChange();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** This device's QR screen pairing, or null; updates when it changes in any window. */
export function usePairing(): QrPairing | null {
  const raw = useSyncExternalStore(subscribe, read, () => null);
  return parse(raw);
}

/** The link a code opens: the customer's phone camera goes straight to their card. */
export function stampQrLink(token: string): string {
  return `${brand.stampLinkOrigin}/q/${token}`;
}

/** The QR itself, changing every 30 seconds, with a thin bar for the time left. */
export function StampQr({ pairing, className }: { pairing: QrPairing; className?: string }) {
  const [code, setCode] = useState<{ token: string; step: number } | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    const tick = () => {
      const now = Date.now() + pairing.offsetMs;
      const step = qrStep(now);
      void signQr(pairing.secret, pairing.pointId, step).then((token) => {
        if (alive) setCode({ token, step });
      });
      const next = (step + 1) * QR_STEP_SECONDS * 1000 - now;
      timer = setTimeout(tick, next + 50);
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [pairing.secret, pairing.pointId, pairing.offsetMs]);

  const left = code
    ? Math.max(0, (code.step + 1) * QR_STEP_SECONDS * 1000 - (Date.now() + pairing.offsetMs))
    : 0;

  return (
    <div className={`flex flex-col items-center gap-2 ${className ?? ''}`}>
      <div className="aspect-square w-full rounded-md bg-white p-2 text-black">
        {code ? (
          <QrCode
            text={stampQrLink(code.token)}
            label="Scan with your phone camera to collect your stamp"
            className="h-full w-full"
          />
        ) : null}
      </div>
      <div className="h-1 w-full overflow-hidden rounded-full bg-line" aria-hidden>
        {code ? (
          <div
            key={code.step}
            className="h-full origin-left bg-accent motion-safe:animate-[qr-left_linear_forwards]"
            style={{
              animationDuration: `${String(left)}ms`,
              transform: `scaleX(${String(left / (QR_STEP_SECONDS * 1000))})`,
            }}
          />
        ) : null}
      </div>
      <style>{`@keyframes qr-left { to { transform: scaleX(0); } }`}</style>
    </div>
  );
}
