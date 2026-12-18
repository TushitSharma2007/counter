import { describe, expect, it } from 'vitest';
import { attendanceTab, type HazriDay } from './hazri.ts';
import { dayTableTab } from './keep.ts';
import { staffRows, staffTab } from './staff.ts';

const day = (o: Partial<HazriDay>): HazriDay => ({
  day: '2026-12-14',
  shopId: 's1',
  employeeId: 'e1',
  name: 'Priya Sharma',
  status: 'present',
  halfDay: false,
  inAt: '2026-12-14T08:30:00Z',
  outAt: '2026-12-14T16:30:00Z',
  outKind: 'self',
  late: false,
  minutes: 480,
  ...o,
});

describe('Staff tab', () => {
  const sales = [
    { day: '2026-12-14', name: 'Priya Sharma', bills: 10, salesPaise: 200_000 },
    { day: '2026-12-15', name: 'priya  sharma', bills: 5, salesPaise: 100_000 },
    { day: '2026-11-30', name: 'Ravi', bills: 2, salesPaise: 30_000 },
  ];
  const days = [day({}), day({ day: '2026-12-15', late: true, minutes: 240 })];

  it('adds each person up by month, matching names whatever the case and spacing', () => {
    const rows = staffRows(sales, days);
    expect(rows.map((r) => [r.month, r.name])).toEqual([
      ['2026-12', 'Priya Sharma'],
      ['2026-11', 'Ravi'],
    ]);
    expect(rows[0]).toMatchObject({
      daysWorked: 2,
      minutes: 720,
      lateDays: 1,
      bills: 15,
      salesPaise: 300_000,
    });
  });

  it('writes sales per hour worked, and red late days', () => {
    const tab = staffTab(sales, days, true);
    expect(tab.title).toBe('Staff');
    // Average bill and sales per hour are formulas on the row: 3000 / 15 and 3000 / 12.
    expect(tab.values[1]).toEqual([
      'December 2026',
      'Priya Sharma',
      2,
      12,
      1,
      15,
      3000,
      '=IF(N(F2)>0,ROUND(G2/F2,2),"")',
      '=IF(N(D2)>0,ROUND(G2/D2,2),"")',
    ]);
    expect(tab.formats).toContainEqual({ row: 1, col: 4, red: true });
  });

  it('shows sales without hours when the café isn’t linked to Hazri', () => {
    const tab = staffTab(sales, [], false);
    expect(tab.values[1]).toEqual([
      'December 2026',
      'Priya Sharma',
      '',
      '',
      '',
      15,
      3000,
      '=IF(N(F2)>0,ROUND(G2/F2,2),"")',
      '',
    ]);
    expect(String(tab.values.at(-1)?.[0])).toMatch(/Link this café to Hazri/);
  });
});

describe('Attendance tab', () => {
  it('shows each person’s shift and when the shop opened and closed', () => {
    const tab = dayTableTab(
      attendanceTab(
        [day({ shiftStart: '14:00', shiftEnd: '22:00' })],
        new Map([['2026-12-14', { openedAt: '2026-12-14T03:35:00Z', closedAt: null }]]),
      ),
    );
    expect(tab.values[2]?.[2]).toBe('14:00 – 22:00');
    expect(tab.values[2]?.[9]).toMatch(/9:05/);
    expect(tab.values[2]?.[10]).toBe('Still open');
  });
});
