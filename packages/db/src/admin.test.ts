import { describe, expect, it } from 'vitest';
import { welcomeFor } from './admin.ts';

const sites = { pos: 'https://counter.example/', loyalty: 'https://imprint.example' };

describe('where an owner sets their password', () => {
  it('is Counter for cafés with billing', () => {
    expect(welcomeFor(sites, ['pos', 'loyalty'])).toBe('https://counter.example/welcome');
  });

  it('is the Imprint console for loyalty-only cafés', () => {
    expect(welcomeFor(sites, ['loyalty'])).toBe('https://imprint.example/merchant/welcome');
  });
});
