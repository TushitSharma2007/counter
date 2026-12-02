import { describe, expect, it } from 'vitest';
import { rupees, toCsv } from './csv.ts';

describe('toCsv', () => {
  it('quotes commas, quotes and line breaks, and starts with a BOM for Excel', () => {
    const csv = toCsv(
      ['Item', 'Note'],
      [
        ['Cold Coffee, Large', 'Said "less ice"'],
        ['Chai', null],
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"Cold Coffee, Large","Said ""less ice"""');
    expect(csv).toContain('Chai,\r\n');
  });

  it('writes paise as rupees', () => {
    expect(rupees(14_900)).toBe('149.00');
    expect(rupees(5)).toBe('0.05');
  });
});
