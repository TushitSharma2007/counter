import { describe, expect, it } from 'vitest';
import { closingText, minutesText, openingText } from './timings.ts';

describe('opening and closing times in words', () => {
  it('counts minutes and hours', () => {
    expect(minutesText(12)).toBe('12 min');
    expect(minutesText(60)).toBe('1 h');
    expect(minutesText(65)).toBe('1 h 5 min');
    expect(minutesText(-10)).toBe('10 min');
  });
  it('says late, or on time when early', () => {
    expect(openingText(0)).toBe('On time');
    expect(openingText(12)).toBe('12 min late');
  });
  it('says early or late at closing', () => {
    expect(closingText(0)).toBe('On time');
    expect(closingText(-10)).toBe('10 min early');
    expect(closingText(20)).toBe('20 min late');
  });
});
