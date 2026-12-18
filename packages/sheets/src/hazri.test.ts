import { describe, expect, it } from 'vitest';
import { attendanceTab, fetchHazri, HazriError, type HazriDay } from './hazri.ts';
import { dayTableTab } from './keep.ts';

const day = (over: Partial<HazriDay>): HazriDay => ({
  day: '2026-12-14',
  shopId: 's1',
  employeeId: 'e1',
  name: 'Pooja',
  status: 'present',
  halfDay: false,
  inAt: '2026-12-14T03:32:00Z',
  outAt: '2026-12-14T12:02:00Z',
  outKind: 'self',
  late: false,
  minutes: 510,
  ...over,
});

describe('Hazri attendance', () => {
  it('writes IN, OUT and minutes worked, newest first, red when late', () => {
    const tab = dayTableTab(
      attendanceTab([
        day({}),
        day({
          day: '2026-12-15',
          name: 'Ravi',
          status: 'late',
          late: true,
          outAt: null,
          outKind: null,
          minutes: null,
        }),
      ]),
    );
    expect(tab.title).toBe('Attendance');
    expect(tab.values[0]?.slice(5, 7)).toEqual(['=SUM(F2:F)', '=SUM(G2:G)']);
    expect(tab.values[2]?.slice(0, 2)).toEqual(['2026-12-15', 'Ravi']);
    expect(tab.values[2]?.[4]).toBe('Still in');
    expect(tab.values[3]?.[3]).toMatch(/9:02/);
    expect(tab.values[3]?.[5]).toBe(510);
    // Hours follow the minutes.
    expect(tab.values[3]?.[6]).toBe('=IF(F4="","",ROUND(F4/60,2))');
    expect(tab.values[3]?.[8]).toBe('Themselves');
    expect(tab.formats).toContainEqual({ row: 2, col: 7, red: true });
  });

  it('has just the totals and the header when there is nothing yet', () => {
    expect(dayTableTab(attendanceTab([])).values).toHaveLength(2);
  });

  it('sends the key in a header and passes Hazri’s refusal on in words', async () => {
    let sent: Headers | undefined;
    const refuse = ((_url: string, init?: RequestInit) => {
      sent = new Headers(init?.headers);
      return Promise.resolve(
        new Response(JSON.stringify({ error: 'That key is not right.' }), { status: 401 }),
      );
    }) as typeof fetch;
    await expect(fetchHazri('hzk_x', '2026-12-01', '2026-12-15', refuse)).rejects.toThrow(
      HazriError,
    );
    expect(sent?.get('x-hazri-key')).toBe('hzk_x');
  });
});
