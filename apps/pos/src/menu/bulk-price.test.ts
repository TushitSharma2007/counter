import { describe, expect, it } from 'vitest';
import { bulkPrice } from './bulk-price';

describe('bulkPrice', () => {
  it('raises by a percentage to the nearest rupee', () => {
    expect(bulkPrice(14900, { pct: 10 })).toBe(16400); // 163.9 -> 164
    expect(bulkPrice(3900, { pct: 5 })).toBe(4100); // 40.95 -> 41
  });
  it('lowers by a percentage', () => {
    expect(bulkPrice(14900, { pct: -10 })).toBe(13400); // 134.1 -> 134
  });
  it('steps by rupees and never goes below zero', () => {
    expect(bulkPrice(14900, { stepPaise: 1000 })).toBe(15900);
    expect(bulkPrice(3900, { stepPaise: -5000 })).toBe(0);
  });
  it('leaves the price alone with no change', () => {
    expect(bulkPrice(14900, {})).toBe(14900);
  });
});
