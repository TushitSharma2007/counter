import { describe, expect, it } from 'vitest';
import { duesLeft, type DueBill } from './dues-left.ts';

const phone = '9876543210';
const bill = (id: string, duePaise: number, createdAt: string): DueBill => ({
  id,
  phone,
  duePaise,
  createdAt,
});
const older = bill('a', 10_000, '2026-12-26T10:00:00Z');
const newer = bill('b', 5_000, '2026-12-27T10:00:00Z');

describe('duesLeft', () => {
  it('keeps the whole due when nothing is paid back', () => {
    const left = duesLeft([older, newer], [], new Map());
    expect(left.get('a')).toBe(10_000);
    expect(left.get('b')).toBe(5_000);
  });

  it('clears the oldest bill first', () => {
    const left = duesLeft(
      [older, newer],
      [{ phone, amountPaise: 10_000, queued: true }],
      new Map(),
    );
    expect(left.get('a')).toBe(0);
    expect(left.get('b')).toBe(5_000);
  });

  it('takes the server balance, less payments here not synced yet', () => {
    const balance = new Map([[phone, 12_000]]);
    const left = duesLeft(
      [older, newer],
      [
        { phone, amountPaise: 3_000, queued: false },
        { phone, amountPaise: 2_000, queued: true },
      ],
      balance,
    );
    // 12,000 owed on the server, 2,000 more paid here: 10,000 left, on the newest bills.
    expect(left.get('b')).toBe(5_000);
    expect(left.get('a')).toBe(5_000);
  });

  it('shows nothing left once the customer is paid up, or paid more', () => {
    const left = duesLeft([older, newer], [], new Map([[phone, -500]]));
    expect(left.get('a')).toBe(0);
    expect(left.get('b')).toBe(0);
  });
});
