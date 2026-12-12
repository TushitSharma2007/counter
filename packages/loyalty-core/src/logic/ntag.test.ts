import { describe, expect, it } from 'vitest';
import { MIRROR_PLACEHOLDER, ntagCommands } from './ntag.ts';
import { parseBasicTap } from './tap.ts';

const LINK = `https://stamp.example/s/0190abcd?t=k3y&${MIRROR_PLACEHOLDER}`;

/** What the tag's memory holds after the page writes, as the tag itself would do it. */
function memory(commands: string[]): number[] {
  const mem = Array<number>(4 * 0x2d).fill(0);
  for (const c of commands.filter((x) => x.startsWith('A2'))) {
    const page = Number.parseInt(c.slice(2, 4), 16);
    for (let i = 0; i < 4; i++)
      mem[page * 4 + i] = Number.parseInt(c.slice(4 + i * 2, 6 + i * 2), 16);
  }
  return mem;
}

/** The tag mirroring its UID and counter where CFG0 points, as on a real tap. */
function tap(commands: string[], uid: string, counter: number): string {
  const mem = memory(commands);
  const cfg0 = mem.slice(0x29 * 4, 0x29 * 4 + 4);
  const start = (cfg0[2] ?? 0) * 4 + (((cfg0[0] ?? 0) >> 4) & 0b11);
  const text = `${uid}x${counter.toString(16).toUpperCase().padStart(6, '0')}`;
  for (let i = 0; i < text.length; i++) mem[start + i] = text.charCodeAt(i);
  // The NDEF record: TLV at page 4, URI payload after the 4-byte record header and prefix code.
  const length = mem[17] ?? 0;
  const payload = mem.slice(16 + 2 + 4, 16 + 2 + length);
  return 'https://' + String.fromCharCode(...payload.slice(1));
}

describe('ntagCommands', () => {
  it('writes the link so the tag mirrors UID and counter into m=', () => {
    const plan = ntagCommands({ url: LINK });
    const link = tap(plan.commands, '04A1B2C3D4E5F6', 42);
    expect(link).toBe('https://stamp.example/s/0190abcd?t=k3y&m=04A1B2C3D4E5F6x00002A');
    expect(parseBasicTap(/[?&]m=([^&]+)/.exec(link)?.[1])).toEqual({
      uid: '04A1B2C3D4E5F6',
      counter: 42,
    });
  });

  it('starts with a read of the configuration and ends with CFG0', () => {
    const { commands } = ntagCommands({ url: LINK });
    expect(commands[0]).toBe('3029');
    expect(commands.at(-2)).toBe('A22A10050000');
    expect(commands.at(-1)?.slice(0, 4)).toBe('A229');
    expect(commands.at(-1)?.slice(-2)).toBe('FF');
    expect(commands.every((c) => /^[0-9A-F]+$/.test(c))).toBe(true);
  });

  it('sets the password before switching protection on, last', () => {
    const { commands } = ntagCommands({ url: LINK, password: '1a2b3c4d', pack: 'beef' });
    const pwd = commands.indexOf('A22B1A2B3C4D');
    expect(pwd).toBeGreaterThan(0);
    expect(commands.indexOf('A22CBEEF0000')).toBe(pwd + 1);
    expect(commands.at(-1)?.slice(-2)).toBe('04');
  });

  it('opens a protected tag first when rewriting it', () => {
    const { commands } = ntagCommands({ url: LINK, currentPassword: '1a2b3c4d' });
    expect(commands[1]).toBe('1B1A2B3C4D');
  });

  it('refuses links it cannot write', () => {
    expect(() => ntagCommands({ url: 'https://stamp.example/s/1' })).toThrow(/m=/);
    expect(() =>
      ntagCommands({ url: `https://x.example/${'a'.repeat(140)}?${MIRROR_PLACEHOLDER}` }),
    ).toThrow(/does not fit/);
    expect(() => ntagCommands({ url: LINK, password: 'xyz' })).toThrow(/hex/);
  });
});
