// An owner's or manager's own phone: its counter code at each outlet, and the last outlet used.
// Cached so billing still opens offline at an outlet this phone has billed at before.
import { PersonalDevice } from '@repo/db';
import { z } from 'zod';

const DEVICES_KEY = 'counter.personal-devices';
const LAST_KEY = 'counter.last-outlet';
const INSTALL_KEY = 'counter.install-id';

const Cached = PersonalDevice.extend({
  outletName: z.string().optional(),
  /** Missing on one cached before every install had its own code. */
  installId: z.string().optional(),
});
type Cached = z.infer<typeof Cached>;
const Cache = z.record(z.string(), Cached);

/**
 * This browser's (or installed app's) own id. The same login on another phone or computer has a
 * different one, so each gets its own counter code and no two share a bill series. Kept when
 * someone signs out.
 */
export function installId(): string | undefined {
  try {
    const kept = localStorage.getItem(INSTALL_KEY);
    if (kept) return kept;
    const made = crypto.randomUUID();
    localStorage.setItem(INSTALL_KEY, made);
    return made;
  } catch {
    return undefined;
  }
}

/** How this device shows up under Staff & devices, e.g. "Satish's phone". */
export function installLabel(name: string): string {
  const ua = navigator.userAgent;
  const what = /Electron/i.test(ua)
    ? 'Windows app'
    : /Android|iPhone|iPad/i.test(ua)
      ? 'phone'
      : 'computer';
  return `${name}’s ${what}`;
}

function readCache(): Record<string, Cached> {
  try {
    const parsed = Cache.safeParse(JSON.parse(localStorage.getItem(DEVICES_KEY) ?? '{}'));
    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
}

export function cachedPersonalDevice(outletId: string): Cached | undefined {
  return readCache()[outletId];
}

export function cachePersonalDevice(device: Cached): void {
  localStorage.setItem(DEVICES_KEY, JSON.stringify({ ...readCache(), [device.outletId]: device }));
}

export function lastOutlet(): string | undefined {
  return localStorage.getItem(LAST_KEY) ?? undefined;
}

export function rememberOutlet(outletId: string): void {
  localStorage.setItem(LAST_KEY, outletId);
}

/** On sign-out the next person on this phone must not inherit these. */
export function forgetPersonal(): void {
  localStorage.removeItem(DEVICES_KEY);
  localStorage.removeItem(LAST_KEY);
}

const drawerKey = (deviceId: string) => `counter.personal-drawer.${deviceId}`;

/**
 * Whether this personal device keeps a cash drawer (start the day, cash in and out, close the
 * day). On unless switched off: a café may bill on an owner's PC as its only counter. An owner's
 * phone that only looks in switches it off once.
 */
export function personalDrawerOn(deviceId: string): boolean {
  try {
    return localStorage.getItem(drawerKey(deviceId)) !== 'off';
  } catch {
    return true;
  }
}

export function savePersonalDrawer(deviceId: string, on: boolean): void {
  localStorage.setItem(drawerKey(deviceId), on ? 'on' : 'off');
}
