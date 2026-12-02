// Reading a basic NTAG21x tap (CLAUDE.md §6.3, LOYALTY_SPEC §5.1). The tag writes its UID and its
// NFC read counter into the link as one block: m=<14 hex UID>x<6 hex counter>. Every real tap
// gives a higher counter, so the server accepts each counter once and only going up.

export interface BasicTap {
  /** 7-byte tag UID, upper-case hex. */
  uid: string;
  /** The tag's NFC read counter (24 bits). */
  counter: number;
}

const MIRROR = /^([0-9A-Fa-f]{14})x([0-9A-Fa-f]{6})$/;

/** The mirror block from a tap link, or null if it isn't one (or the tag isn't set up yet). */
export function parseBasicTap(m: string | null | undefined): BasicTap | null {
  const match = MIRROR.exec(m ?? '');
  if (!match) return null;
  const uid = (match[1] ?? '').toUpperCase();
  // A tag whose mirror isn't switched on still shows the zeros written at set-up.
  if (/^0+$/.test(uid)) return null;
  return { uid, counter: Number.parseInt(match[2] ?? '0', 16) };
}

export type TapCheck =
  | { ok: true; counter: number; firstTap: boolean }
  | { ok: false; code: 'not_a_tap' | 'wrong_tag' | 'already_used' };

/**
 * Whether a tap may make a stamp intent. The first tap fixes which tag this stamp point is;
 * after that, the UID must match and the counter must be higher than any seen before.
 */
export function checkBasicTap(
  tap: BasicTap | null,
  point: { tagUid: string | null; lastCounter: number | null },
): TapCheck {
  if (!tap) return { ok: false, code: 'not_a_tap' };
  if (point.tagUid !== null && point.tagUid.toUpperCase() !== tap.uid) {
    return { ok: false, code: 'wrong_tag' };
  }
  if (point.lastCounter !== null && tap.counter <= point.lastCounter) {
    return { ok: false, code: 'already_used' };
  }
  return { ok: true, counter: tap.counter, firstTap: point.tagUid === null };
}
