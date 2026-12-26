import { describe, expect, it } from 'vitest';
import { orgGstScheme } from './gst.ts';

describe('orgGstScheme', () => {
  it('reads each setting as stored', () => {
    expect(orgGstScheme('regular')).toBe('regular');
    expect(orgGstScheme('composition')).toBe('composition');
    expect(orgGstScheme('unregistered')).toBe('unregistered');
  });

  it('reads anything else as regular', () => {
    expect(orgGstScheme('platform')).toBe('regular');
    expect(orgGstScheme('')).toBe('regular');
  });
});
