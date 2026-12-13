import { describe, expect, it } from 'vitest';
import { fromBase64Url, qrStep, readQr, signQr, toBase64Url, verifyQr } from './qr.ts';

const POINT = '0192f3a4-5b6c-7d8e-9fa0-b1c2d3e4f506';
const SECRET = toBase64Url(new Uint8Array(32).map((_, i) => i * 7));
const AT = Date.UTC(2026, 11, 13, 9, 30, 0);

describe('base64url', () => {
  it('round-trips any length', () => {
    for (let n = 0; n < 40; n++) {
      const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) & 0xff);
      const text = toBase64Url(bytes);
      expect(text).not.toMatch(/[=+/]/);
      expect(text).toHaveLength(Math.ceil((n * 8) / 6));
      expect(fromBase64Url(text)).toEqual(bytes);
    }
  });

  it('refuses text that is not base64url', () => {
    expect(fromBase64Url('ab+c')).toBeNull();
    expect(fromBase64Url('abcde')).toBeNull();
  });
});

describe('the rotating stamp QR', () => {
  it('signs the point and step with HMAC-SHA256, cut to 12 bytes', async () => {
    // Worked out separately with Node's crypto.createHmac.
    expect(SECRET).toBe('AAcOFRwjKjE4P0ZNVFtiaXB3foWMk5qhqK-2vcTL0tk');
    const step = qrStep(AT);
    expect(step).toBe(59905140);
    const token = await signQr(SECRET, POINT, step);
    expect(token).toBe('AZLzpFtsfY6foLHC0-T1BgOSFHRIhOmdCjS5dYW0ZrE');
    expect(readQr(token)).toEqual({ pointId: POINT, step });
  });

  it('changes every 30 seconds', async () => {
    expect(qrStep(AT + 29_999)).toBe(qrStep(AT));
    expect(qrStep(AT + 30_000)).toBe(qrStep(AT) + 1);
    const a = await signQr(SECRET, POINT, qrStep(AT));
    const b = await signQr(SECRET, POINT, qrStep(AT) + 1);
    expect(a).not.toBe(b);
  });

  it('accepts the current step and one either side, then expires', async () => {
    const token = await signQr(SECRET, POINT, qrStep(AT));
    await expect(verifyQr(SECRET, token, AT)).resolves.toMatchObject({ ok: true, pointId: POINT });
    await expect(verifyQr(SECRET, token, AT + 30_000)).resolves.toMatchObject({ ok: true });
    await expect(verifyQr(SECRET, token, AT - 30_000)).resolves.toMatchObject({ ok: true });
    await expect(verifyQr(SECRET, token, AT + 61_000)).resolves.toEqual({
      ok: false,
      code: 'expired',
    });
  });

  it('refuses a code made with another secret, or edited', async () => {
    const other = toBase64Url(new Uint8Array(32).fill(9));
    const token = await signQr(other, POINT, qrStep(AT));
    await expect(verifyQr(SECRET, token, AT)).resolves.toEqual({ ok: false, code: 'not_a_code' });

    const good = await signQr(SECRET, POINT, qrStep(AT));
    const bytes = fromBase64Url(good) ?? new Uint8Array();
    bytes[19] = (bytes[19] ?? 0) ^ 1; // move the step on by one without re-signing
    await expect(verifyQr(SECRET, toBase64Url(bytes), AT)).resolves.toEqual({
      ok: false,
      code: 'not_a_code',
    });
    await expect(verifyQr(SECRET, 'hello', AT)).resolves.toEqual({
      ok: false,
      code: 'not_a_code',
    });
  });
});
