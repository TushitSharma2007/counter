import { describe, expect, it } from 'vitest';
import { decideClaim, rewardTitle } from './claim.ts';
import { NEW_CARD } from './evaluate.ts';
import { TEMPLATES } from './program.ts';

const base = {
  program: TEMPLATES.classic,
  stampMode: 'bill_match' as const,
  method: 'nfc_basic' as const,
  card: NEW_CARD,
  outletId: 'outlet-1',
  at: '2026-12-02T09:00:00Z',
  matchedOrderId: null,
  approvedByStaff: false,
};

describe('decideClaim', () => {
  it('stamps at once when the customer is on a recent bill', () => {
    const d = decideClaim({ ...base, matchedOrderId: 'order-1' });
    expect(d).toMatchObject({
      kind: 'approve',
      count: 1,
      posOrderId: 'order-1',
      reason: 'Bill matched',
    });
  });

  it('refuses when there is no recent bill with their number, and says why', () => {
    const d = decideClaim({ ...base, billMatchMinutes: 5 });
    expect(d.kind).toBe('reject');
    if (d.kind === 'reject') expect(d.reason).toMatch(/last 5 minutes/);
  });

  it('asks the counter when the café approves every stamp', () => {
    expect(decideClaim({ ...base, stampMode: 'staff_approval' })).toEqual({ kind: 'pending' });
  });

  it('uses the outlet’s own number of stamps for the reward', () => {
    const d = decideClaim({
      ...base,
      card: { ...NEW_CARD, stamps: 4 },
      matchedOrderId: 'order-1',
      stampsNeeded: 5,
    });
    expect(d).toMatchObject({ kind: 'approve', rewards: [{ title: 'Free Cold Coffee' }] });
    if (d.kind === 'approve') expect(d.next.stamps).toBe(0);
  });

  it('never stamps a basic tag on its own, whatever the setting says', () => {
    expect(decideClaim({ ...base, stampMode: 'automatic' })).toEqual({ kind: 'pending' });
    expect(decideClaim({ ...base, stampMode: 'automatic', method: 'nfc_424' })).toMatchObject({
      kind: 'approve',
    });
  });

  it('stamps when the counter approves', () => {
    expect(decideClaim({ ...base, approvedByStaff: true })).toMatchObject({
      kind: 'approve',
      reason: 'Approved at the counter',
    });
  });

  it('refuses inside the cooldown when the café sets one, with when to come back', () => {
    const program = { ...TEMPLATES.classic, limits: { cooldownMinutes: 120 } };
    const card = {
      ...NEW_CARD,
      stamps: 1,
      lastStampAt: '2026-12-02T08:30:00Z',
      lastStampAtByOutlet: { 'outlet-1': '2026-12-02T08:30:00Z' },
    };
    const d = decideClaim({ ...base, program, card, matchedOrderId: 'order-1' });
    expect(d.kind).toBe('reject');
    if (d.kind === 'reject') expect(d.retryAt).toBeDefined();
  });

  it('unlocks the reward on the last stamp, with its title', () => {
    const d = decideClaim({ ...base, card: { ...NEW_CARD, stamps: 8 }, approvedByStaff: true });
    expect(d).toMatchObject({ kind: 'approve', rewards: [{ title: 'Free Cold Coffee' }] });
  });

  it('refuses when the café has no card set up', () => {
    expect(decideClaim({ ...base, program: null }).kind).toBe('reject');
  });
});

describe('rewardTitle', () => {
  it('says what the reward is', () => {
    expect(rewardTitle({ kind: 'percent_off', percent: 20 })).toBe('20% off');
    expect(rewardTitle({ kind: 'flat_off', amountPaise: 10_000 })).toBe('₹100 off');
    expect(rewardTitle({ kind: 'bogo', name: 'Latte' })).toBe('Buy one get one: Latte');
  });
});
