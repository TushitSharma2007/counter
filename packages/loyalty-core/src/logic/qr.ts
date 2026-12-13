// The rotating stamp QR (CLAUDE.md §6.3, LOYALTY_SPEC §5.2). A paired counter screen makes a new
// code every 30 seconds by itself, TOTP-style, from a secret only it and the server know; nothing
// is fetched while it runs. The server accepts the current step and one either side (about a
// minute, for clock drift), so a photo of the code is soon useless.
//
// Token: base64url of 32 bytes = stamp point id (16) + step (4, big-endian) + HMAC-SHA256 of
// those 20 bytes under the display secret, cut to 12 bytes.

/** Seconds each code lasts. */
export const QR_STEP_SECONDS = 30;

/** The 30-second step a moment falls in. */
export function qrStep(ms: number): number {
  return Math.floor(ms / 1000 / QR_STEP_SECONDS);
}

// Web Crypto is in browsers, Deno and Node; the shared tsconfig has no DOM types, so the two
// calls used here are typed by hand.
interface Subtle {
  importKey(
    format: 'raw',
    key: Uint8Array,
    algorithm: { name: 'HMAC'; hash: 'SHA-256' },
    extractable: false,
    usages: ['sign'],
  ): Promise<unknown>;
  sign(algorithm: 'HMAC', key: unknown, data: Uint8Array): Promise<ArrayBuffer>;
}
const subtle = (): Subtle =>
  (globalThis as unknown as { crypto: { subtle: Subtle } }).crypto.subtle;

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

export function toBase64Url(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    const chars = Math.min(4, Math.ceil(((bytes.length - i) * 8) / 6));
    for (let c = 0; c < chars; c++) out += ALPHABET.charAt((n >> (18 - 6 * c)) & 63);
  }
  return out;
}

export function fromBase64Url(text: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text) || text.length % 4 === 1) return null;
  const bytes = new Uint8Array(Math.floor((text.length * 6) / 8));
  let bits = 0;
  let value = 0;
  let at = 0;
  for (const ch of text) {
    value = (value << 6) | ALPHABET.indexOf(ch);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes[at++] = (value >> bits) & 0xff;
    }
  }
  return bytes;
}

function uuidBytes(id: string): Uint8Array | null {
  const hex = id.replace(/-/g, '');
  if (!/^[0-9a-fA-F]{32}$/.test(hex)) return null;
  const out = new Uint8Array(16);
  for (let i = 0; i < 16; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function bytesUuid(b: Uint8Array): string {
  const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function mac(secret: Uint8Array, body: Uint8Array): Promise<Uint8Array> {
  const key = await subtle().importKey('raw', secret, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await subtle().sign('HMAC', key, body)).slice(0, 12);
}

/** The code a display shows for a step. `secret` is the base64url secret from pairing. */
export async function signQr(secret: string, pointId: string, step: number): Promise<string> {
  const key = fromBase64Url(secret);
  const id = uuidBytes(pointId);
  if (!key || !id) throw new Error('Not a paired display');
  const body = new Uint8Array(20);
  body.set(id, 0);
  new DataView(body.buffer).setUint32(16, step);
  const out = new Uint8Array(32);
  out.set(body, 0);
  out.set(await mac(key, body), 20);
  return toBase64Url(out);
}

/** Which stamp point and step a code claims to be (not checked yet), or null if it isn't one. */
export function readQr(token: string): { pointId: string; step: number } | null {
  const bytes = fromBase64Url(token);
  if (bytes?.length !== 32) return null;
  return {
    pointId: bytesUuid(bytes.slice(0, 16)),
    step: new DataView(bytes.buffer).getUint32(16),
  };
}

export type QrCheck =
  { ok: true; pointId: string; step: number } | { ok: false; code: 'not_a_code' | 'expired' };

/** Whether a scanned code is genuine (signed with this secret) and still current. */
export async function verifyQr(secret: string, token: string, nowMs: number): Promise<QrCheck> {
  const read = readQr(token);
  if (!read) return { ok: false, code: 'not_a_code' };
  const expected = await signQr(secret, read.pointId, read.step).catch(() => null);
  if (expected === null || !sameText(expected, token)) return { ok: false, code: 'not_a_code' };
  if (Math.abs(qrStep(nowMs) - read.step) > 1) return { ok: false, code: 'expired' };
  return { ok: true, ...read };
}

/** Compares without stopping at the first difference. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
