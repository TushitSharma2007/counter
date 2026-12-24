import { registerSW } from 'virtual:pwa-register';

/** How long nobody touches the counter before a waiting new version loads. */
const IDLE_MS = 5 * 60 * 1000;
/** How often an open Counter asks whether there is a new version. */
const CHECK_MS = 60 * 60 * 1000;

let busy = false;

/** Set while a bill is being made, so a new version never loads over it. */
export function markBusy(next: boolean): void {
  busy = next;
}

/**
 * A new version loads by itself once the counter has been left alone for a few minutes with
 * nothing on the bill. Before, it waited until every Counter window was closed, and counters left
 * open for days kept running old code (Coffee Century, 21 to 23 Dec).
 */
export function startUpdates(): void {
  let waiting = false;
  let touched = Date.now();
  const update = registerSW({
    immediate: true,
    onNeedRefresh() {
      waiting = true;
    },
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      setInterval(() => {
        if (navigator.onLine) void registration.update().catch(() => undefined);
      }, CHECK_MS);
    },
  });
  const touch = () => {
    touched = Date.now();
  };
  window.addEventListener('pointerdown', touch, { passive: true });
  window.addEventListener('keydown', touch, { passive: true });
  setInterval(() => {
    if (waiting && !busy && Date.now() - touched > IDLE_MS) {
      waiting = false;
      void update(true);
    }
  }, 30_000);
}
