import { describe, expect, it } from 'vitest';
import {
  colName,
  dayTableTab,
  isKeptLayout,
  liveFrom,
  planDayTable,
  readDay,
  type DayTable, lateCloses } from './keep.ts';

const table = (days: string[]): DayTable => ({
  title: 'Daily sales',
  header: ['Business day', 'Bills', 'Sales'],
  sums: [1, 2],
  rows: days.map((day, i) => ({
    day,
    cells: (n) => [day, i + 1, `=B${String(n)}*100`],
  })),
});

describe('kept tables', () => {
  it('names columns past Z and reads days back from Google', () => {
    expect([colName(0), colName(25), colName(26), colName(27), colName(51)]).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'AZ',
    ]);
    // Google keeps a typed day as a date and sends it back as a day count.
    expect(readDay(46374)).toBe('2026-12-18');
    expect(readDay('2026-12-18')).toBe('2026-12-18');
    expect(readDay('Note: rent paid late')).toBeNull();
    expect(readDay(12)).toBeNull();
    expect(liveFrom('2026-12-18')).toBe('2026-12-17');
  });

  it('writes a Total row of formulas over the header, newest day first', () => {
    const tab = dayTableTab(table(['2026-12-16', '2026-12-18', '2026-12-17']));
    expect(tab.values[0]).toEqual(['Total', '=SUM(B2:B)', '=SUM(C2:C)']);
    expect(tab.values[1]).toEqual(['Business day', 'Bills', 'Sales']);
    expect(tab.values.slice(2).map((r) => r[0])).toEqual([
      '2026-12-18',
      '2026-12-17',
      '2026-12-16',
    ]);
    // A row's formula points at its own row.
    expect(tab.values[2]?.[2]).toBe('=B3*100');
    expect(tab.frozen).toBe(2);
    expect(isKeptLayout(table([]), ['Total', 'Business day'])).toBe(true);
    expect(isKeptLayout(table([]), ['Business day', '2026-12-18'])).toBe(false);
  });

  it('rewrites today and yesterday and leaves older days as the café left them', () => {
    // The sheet has 17 Dec (live), and 16 and 15 Dec (kept). Counter now has 18 Dec too.
    const plan = planDayTable(
      table(['2026-12-18', '2026-12-17', '2026-12-16', '2026-12-15']),
      ['2026-12-17', '2026-12-16', '2026-12-15'],
      '2026-12-17',
    );
    // 18 Dec is a new row on top (sheet row 3); 17 Dec is written again under it.
    expect(plan.rows).toEqual([{ insert: { at: 2, count: 1 } }]);
    expect(plan.writes.map((w) => [w.row, w.values.map((r) => r[0])])).toEqual([
      [0, ['Total', 'Business day']],
      [2, ['2026-12-18']],
      [3, ['2026-12-17']],
    ]);
    // Formulas are written for the row each day ends up on.
    expect(plan.writes[2]?.values[0]?.[2]).toBe('=B4*100');
  });

  it('rewrites an older day once more when its drawer closed late', () => {
    // 18 Dec was left open and closed on 22 Dec: its row is written again, 17 Dec's is not.
    const plan = planDayTable(
      table(['2026-12-22', '2026-12-21', '2026-12-18', '2026-12-17']),
      ['2026-12-22', '2026-12-21', '2026-12-18', '2026-12-17'],
      '2026-12-21',
      new Set(['2026-12-18']),
    );
    expect(plan.writes.slice(1).map((w) => w.values[0]?.[0])).toEqual([
      '2026-12-22',
      '2026-12-21',
      '2026-12-18',
    ]);
  });

  it('finds the older days whose drawer closed in the last two days', () => {
    const now = new Date('2026-12-22T12:00:00Z');
    expect([
      ...lateCloses(
        [
          { day: '2026-12-22', closedAt: '2026-12-22T10:00:00Z' },
          { day: '2026-12-18', closedAt: '2026-12-22T05:00:00Z' },
          { day: '2026-12-17', closedAt: '2026-12-17T18:00:00Z' },
          { day: '2026-12-16', closedAt: null },
        ],
        '2026-12-21',
        now,
      ),
    ]).toEqual(['2026-12-18']);
  });

  it('keeps rows the café added under a day, and their own notes', () => {
    // A note row (no day) under 16 Dec stays with 16 Dec; 15 Dec is missing and gets added.
    const plan = planDayTable(
      table(['2026-12-17', '2026-12-16', '2026-12-15']),
      ['2026-12-17', '2026-12-16', null, '2026-12-14'],
      '2026-12-17',
    );
    expect(plan.rows).toEqual([{ insert: { at: 5, count: 1 } }]);
    expect(plan.writes.slice(1).map((w) => [w.row, w.values[0]?.[0]])).toEqual([
      [2, '2026-12-17'],
      [5, '2026-12-15'],
    ]);
  });

  it('takes away live rows Counter no longer has, and adds days missed while it was away', () => {
    // Two rows for 18 Dec in the sheet, one now (an expense removed); 17 and 16 Dec never made it.
    const plan = planDayTable(
      table(['2026-12-18', '2026-12-17', '2026-12-16']),
      ['2026-12-18', '2026-12-18', '2026-12-15'],
      '2026-12-17',
    );
    expect(plan.writes.slice(1).map((w) => [w.row, w.values.map((r) => r[0])])).toEqual([
      [2, ['2026-12-18']],
      [3, ['2026-12-17']],
      [4, ['2026-12-16']],
    ]);
    // Bottom up: 16 and 17 Dec go in above 15 Dec, then the extra 18 Dec row goes.
    expect(plan.rows).toEqual([
      { insert: { at: 4, count: 1 } },
      { insert: { at: 4, count: 1 } },
      { delete: { at: 3, count: 1 } },
    ]);
  });
});
