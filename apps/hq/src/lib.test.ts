import { describe, expect, it } from 'vitest';
import { addDays, periodEnd, todayIst, whatsAppSetup } from './lib.ts';

describe('periodEnd', () => {
  it('runs to the day before the same date next month', () => {
    expect(periodEnd('2026-11-13', 1)).toBe('2026-12-12');
    expect(periodEnd('2026-11-13', 12)).toBe('2027-11-12');
  });

  it('clamps at month ends', () => {
    expect(periodEnd('2027-01-31', 1)).toBe('2027-02-27');
    expect(periodEnd('2027-12-01', 1)).toBe('2027-12-31');
  });
});

describe('dates', () => {
  it('uses the Indian date, which changes at 6:30 pm UTC', () => {
    expect(todayIst(new Date('2026-11-13T18:29:00Z'))).toBe('2026-11-13');
    expect(todayIst(new Date('2026-11-13T18:31:00Z'))).toBe('2026-11-14');
  });

  it('adds days across months', () => {
    expect(addDays('2026-11-30', 1)).toBe('2026-12-01');
  });
});

describe('whatsAppSetup', () => {
  it('sends to the owner’s Indian number', () => {
    expect(whatsAppSetup('https://x', 'Meera', 'Bean There', '+919876543210')).toMatch(
      /^https:\/\/wa\.me\/919876543210\?text=/,
    );
    expect(whatsAppSetup('https://x', 'Meera', 'Bean There', '9876543210')).toMatch(
      /^https:\/\/wa\.me\/919876543210\?/,
    );
  });
});
