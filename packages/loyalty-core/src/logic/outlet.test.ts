import { describe, expect, it } from 'vitest';
import { maskPhone, tiersForOutlet } from './outlet.ts';

const cookie = { at: 5, name: 'Cookie' };
const coffee = { at: 10, name: 'Coffee' };

describe('tiersForOutlet', () => {
  it('keeps the business’s tiers when the outlet has no number of its own', () => {
    expect(tiersForOutlet([cookie, coffee], null)).toEqual([cookie, coffee]);
  });

  it('moves the last tier to the outlet’s number', () => {
    expect(tiersForOutlet([coffee], 6)).toEqual([{ at: 6, name: 'Coffee' }]);
  });

  it('drops an earlier tier that no longer comes first', () => {
    expect(tiersForOutlet([cookie, coffee], 4)).toEqual([{ at: 4, name: 'Coffee' }]);
    expect(tiersForOutlet([cookie, coffee], 8)).toEqual([cookie, { at: 8, name: 'Coffee' }]);
  });
});

describe('maskPhone', () => {
  it('shows the first two and last three digits', () => {
    expect(maskPhone('9876543210')).toBe('98•••••210');
  });
});
