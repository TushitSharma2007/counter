import { describe, expect, it } from 'vitest';
import { checkBasicTap, parseBasicTap } from './tap.ts';

describe('parseBasicTap', () => {
  it('reads the UID and counter from the mirror block', () => {
    expect(parseBasicTap('04a1b2c3d4e5f6x00002A')).toEqual({ uid: '04A1B2C3D4E5F6', counter: 42 });
  });

  it('refuses anything else, including a tag whose mirror is off', () => {
    expect(parseBasicTap('00000000000000x000000')).toBeNull();
    expect(parseBasicTap('04A1B2C3D4E5F6-00002A')).toBeNull();
    expect(parseBasicTap('04A1B2C3D4E5x00002A')).toBeNull();
    expect(parseBasicTap(undefined)).toBeNull();
  });
});

describe('checkBasicTap', () => {
  const tap = { uid: '04A1B2C3D4E5F6', counter: 10 };

  it('learns the tag on its first tap', () => {
    expect(checkBasicTap(tap, { tagUid: null, lastCounter: null })).toEqual({
      ok: true,
      counter: 10,
      firstTap: true,
    });
  });

  it('accepts only a higher counter from the same tag', () => {
    const point = { tagUid: '04a1b2c3d4e5f6', lastCounter: 9 };
    expect(checkBasicTap(tap, point)).toMatchObject({ ok: true, firstTap: false });
    expect(checkBasicTap(tap, { ...point, lastCounter: 10 })).toEqual({
      ok: false,
      code: 'already_used',
    });
    expect(checkBasicTap({ ...tap, uid: '04FFFFFFFFFFFF' }, point)).toEqual({
      ok: false,
      code: 'wrong_tag',
    });
    expect(checkBasicTap(null, point)).toEqual({ ok: false, code: 'not_a_tap' });
  });
});
