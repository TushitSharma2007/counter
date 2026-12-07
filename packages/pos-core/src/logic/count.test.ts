import { describe, expect, it } from 'vitest';
import { countPaise, reconcile, tidyCount } from './count.ts';
import { cashMovement, closeShift, openShift, summariseShift } from './shift.ts';

const by = { membershipId: 'm1', name: 'Priya Sharma' };
const now = '2026-12-07T03:00:00.000Z';

describe('counting notes', () => {
  it('adds up notes and coins', () => {
    expect(countPaise({ '500': 12, '200': 3, '100': 4, '10': 7, '1': 3 })).toBe(707_300);
    expect(countPaise({})).toBe(0);
  });

  it('refuses counts that can’t be real', () => {
    expect(() => countPaise({ '100': -1 })).toThrow(RangeError);
    expect(() => countPaise({ '100': 1.5 })).toThrow(RangeError);
    expect(() => countPaise({ '100': 100_000 })).toThrow(RangeError);
  });

  it('keeps only the rows with something in them', () => {
    expect(tidyCount({ '500': 2, '200': 0, '1': 4 })).toEqual({ '500': 2, '1': 4 });
  });

  it('must add up to the cash it stands for', () => {
    expect(
      openShift({
        deviceId: 'd1',
        openingCashPaise: 120_000,
        openingCount: { '500': 2, '100': 2 },
        by,
        now,
      }).openingCount,
    ).toEqual({ '500': 2, '100': 2 });
    expect(() =>
      openShift({ deviceId: 'd1', openingCashPaise: 1_000, openingCount: { '500': 1 }, by, now }),
    ).toThrow(/add up/);
    expect(() =>
      closeShift({
        shiftId: 's1',
        countedCashPaise: 1_000,
        expectedCashPaise: 1_000,
        closingCount: { '20': 1 },
        by,
        now,
      }),
    ).toThrow(/add up/);
  });
});

describe('cash movements with a purpose', () => {
  const base = { shiftId: 's1', by, now, reason: 'Owner' };

  it('knows which way each purpose goes', () => {
    expect(
      cashMovement({ ...base, kind: 'out', purpose: 'withdrawal', amountPaise: 500_000 }).purpose,
    ).toBe('withdrawal');
    expect(() =>
      cashMovement({ ...base, kind: 'in', purpose: 'withdrawal', amountPaise: 100 }),
    ).toThrow(RangeError);
    expect(() =>
      cashMovement({ ...base, kind: 'out', purpose: 'top_up', amountPaise: 100 }),
    ).toThrow(RangeError);
  });

  it('needs a category for an expense, and leaves plain ones as they were', () => {
    expect(() =>
      cashMovement({ ...base, kind: 'out', purpose: 'expense', amountPaise: 100 }),
    ).toThrow(/category/);
    const milk = cashMovement({
      ...base,
      kind: 'out',
      purpose: 'expense',
      category: ' Milk ',
      amountPaise: 12_000,
    });
    expect(milk).toMatchObject({ purpose: 'expense', category: 'Milk' });
    const plain = cashMovement({ ...base, kind: 'in', amountPaise: 100 });
    expect(plain.purpose).toBeUndefined();
    expect(plain.category).toBeUndefined();
  });

  it('are counted by purpose in the day’s summary', () => {
    const s = summariseShift(
      { openingCashPaise: 200_000 },
      [
        { kind: 'in', purpose: 'top_up', amountPaise: 50_000 },
        { kind: 'out', purpose: 'withdrawal', amountPaise: 100_000 },
        { kind: 'out', purpose: 'expense', amountPaise: 12_000 },
        { kind: 'out', amountPaise: 1_000 },
      ],
      [
        {
          voided: false,
          totalPaise: 30_000,
          payments: [
            { id: 'p1', mode: 'upi', amountPaise: 20_000, tenderedPaise: null },
            { id: 'p2', mode: 'card', amountPaise: 10_000, tenderedPaise: null },
          ],
        },
      ],
      [{ kind: 'due', mode: 'upi', amountPaise: 5_000 }],
    );
    expect(s).toMatchObject({
      topUpPaise: 50_000,
      withdrawalPaise: 100_000,
      drawerExpensePaise: 12_000,
      expectedUpiPaise: 25_000,
      expectedCardPaise: 10_000,
      expectedCashPaise: 137_000,
    });
  });
});

describe('POS against actual', () => {
  it('shows each mode’s difference and the final', () => {
    const r = reconcile(
      { cashPaise: 150_000, upiPaise: 80_000, cardPaise: 20_000 },
      { cashPaise: 149_000, upiPaise: 80_000, cardPaise: null },
    );
    expect(r.rows.map((x) => x.differencePaise)).toEqual([-1_000, 0, null]);
    expect(r.final).toEqual({ posPaise: 230_000, actualPaise: 229_000, differencePaise: -1_000 });
    expect(r.balanced).toBe(false);
  });

  it('is balanced when every checked mode matches', () => {
    expect(
      reconcile(
        { cashPaise: 100, upiPaise: 200, cardPaise: 0 },
        { cashPaise: 100, upiPaise: 200, cardPaise: null },
      ).balanced,
    ).toBe(true);
  });
});
