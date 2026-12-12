// Writing a basic NTAG21x stamp tag by hand (CLAUDE.md §6.3, docs/NFC_STAMP_HARDWARE.md §3.1): the
// raw commands that NFC Tools on Android sends ("Advanced NFC commands"), or any reader that can
// send NFC-A frames. One list does the whole tag: the link as an NDEF record, the UID + counter
// mirror pointed at the `m=` placeholder, the read counter switched on, and optionally a password
// so nobody else can rewrite it. Each command is hex without spaces; the reader adds the CRC.

export type NtagChip = 'ntag213' | 'ntag215' | 'ntag216';

/** Where each chip's configuration pages start, and its last user-memory page. */
const CHIPS: Record<NtagChip, { cfg0: number; lastUserPage: number }> = {
  ntag213: { cfg0: 0x29, lastUserPage: 0x27 },
  ntag215: { cfg0: 0x83, lastUserPage: 0x81 },
  ntag216: { cfg0: 0xe3, lastUserPage: 0xe1 },
};

/** What the tag writes over: 14 hex UID, an `x`, 6 hex counter (the form parseBasicTap reads). */
export const MIRROR_PLACEHOLDER = 'm=00000000000000x000000';

/** NDEF URI prefixes the record can abbreviate (NFC Forum URI RTD). */
const PREFIXES: [string, number][] = [
  ['https://www.', 0x02],
  ['http://www.', 0x01],
  ['https://', 0x04],
  ['http://', 0x03],
];

/** The factory value of CFG1's three reserved bytes, written back unchanged. */
const CFG1_RESERVED = [0x05, 0x00, 0x00];

export interface NtagPlan {
  /** In order. The first, a read of the configuration pages, only checks the chip. */
  commands: string[];
  /** Where the mirror starts: page and byte within the page. */
  mirror: { page: number; byte: number };
  /** What a read of the configuration pages should start with on a factory-fresh tag. */
  expectConfig: string;
}

const hex = (bytes: number[]) =>
  bytes
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();

function fourBytes(value: string, name: string, length = 8): number[] {
  if (!new RegExp(`^[0-9a-fA-F]{${String(length)}}$`).test(value)) {
    throw new Error(`${name} must be ${String(length)} hex characters`);
  }
  const out: number[] = [];
  for (let i = 0; i < length; i += 2) out.push(Number.parseInt(value.slice(i, i + 2), 16));
  return out;
}

export function ntagCommands(input: {
  url: string;
  chip?: NtagChip;
  /** 8 hex characters: the tag then refuses writes without it. Leave out while testing. */
  password?: string;
  /** 4 hex characters the tag answers a correct password with. */
  pack?: string;
  /** The tag's password now, when it is being rewritten. */
  currentPassword?: string;
}): NtagPlan {
  const chip = CHIPS[input.chip ?? 'ntag213'];
  const at = input.url.indexOf(MIRROR_PLACEHOLDER);
  if (input.url.split(MIRROR_PLACEHOLDER).length !== 2) {
    throw new Error(`The link needs ${MIRROR_PLACEHOLDER} exactly once`);
  }
  if (!/^[\x21-\x7e]+$/.test(input.url)) throw new Error('The link must be plain ASCII');

  const [prefix, code] = PREFIXES.find(([p]) => input.url.startsWith(p)) ?? ['', 0x00];
  const rest = input.url.slice(prefix.length);
  const uri = Array.from({ length: rest.length }, (_, i) => rest.charCodeAt(i));
  const payload = [code, ...uri];
  if (payload.length > 255) throw new Error('The link is too long for a short record');
  // Short well-known record "U": header, type length, payload length, type.
  const record = [0xd1, 0x01, payload.length, 0x55, ...payload];
  if (record.length > 254) throw new Error('The link is too long');
  const tlv = [0x03, record.length, ...record, 0xfe];

  const capacity = (chip.lastUserPage - 4 + 1) * 4;
  if (tlv.length > capacity) throw new Error('The link does not fit on this tag');
  while (tlv.length % 4 !== 0) tlv.push(0x00);

  // Mirror start: absolute byte address of the first 0 after "m=" (user memory starts at page 4).
  const offset = 16 + 2 + 4 + 1 + (at - prefix.length) + 2;
  const mirror = { page: Math.floor(offset / 4), byte: offset % 4 };
  if (offset + 21 > (chip.lastUserPage + 1) * 4) throw new Error('The mirror would not fit');

  const commands: string[] = [hex([0x30, chip.cfg0])];
  if (input.currentPassword) {
    commands.push(hex([0x1b, ...fourBytes(input.currentPassword, 'currentPassword')]));
  }
  for (let i = 0; i < tlv.length; i += 4) {
    commands.push(hex([0xa2, 4 + i / 4, ...tlv.slice(i, i + 4)]));
  }

  let auth0 = 0xff;
  if (input.password) {
    const pwd = fourBytes(input.password, 'password');
    const pack = fourBytes(input.pack ?? '0000', 'pack', 4);
    commands.push(hex([0xa2, chip.cfg0 + 2, ...pwd]));
    commands.push(hex([0xa2, chip.cfg0 + 3, ...pack, 0x00, 0x00]));
    // Writes to user memory and the configuration need the password; reads stay open.
    auth0 = 0x04;
  }
  // CFG1 ACCESS: NFC_CNT_EN on, reads unprotected, no lock of the configuration.
  commands.push(hex([0xa2, chip.cfg0 + 1, 0x10, ...CFG1_RESERVED]));
  // CFG0: MIRROR_CONF = UID and counter, MIRROR_BYTE, STRG_MOD_EN (factory default), MIRROR_PAGE,
  // AUTH0 last: from here on, writes need the password.
  const mirrorByte = (0b11 << 6) | (mirror.byte << 4) | 0x04;
  commands.push(hex([0xa2, chip.cfg0, mirrorByte, 0x00, mirror.page, auth0]));

  return { commands, mirror, expectConfig: hex([0x04, 0x00, 0x00, 0xff, 0x00, 0x05, 0x00, 0x00]) };
}
