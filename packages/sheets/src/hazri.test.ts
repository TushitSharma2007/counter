import { describe, expect, it } from 'vitest';
import { attendanceTab, fetchHazri, HazriError, type HazriDay } from './hazri.ts';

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
    const tab = attendanceTab(
      [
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
      ],
      '10 No.',
    );
    expect(tab.title).toBe('Attendance');
    expect(tab.values[1]?.slice(0, 2)).toEqual(['2026-12-15', 'Ravi']);
    expect(tab.values[1]?.[4]).toBe('Still in');
    expect(tab.values[2]?.[3]).toMatch(/9:02/);
    expect(tab.values[2]?.[5]).toBe(510);
    expect(tab.values[2]?.[6]).toBe(8.5);
    expect(tab.values[2]?.[8]).toBe('Themselves');
    expect(tab.formats).toContainEqual({ row: 1, col: 7, red: true });
  });

  it('says so when there is nothing yet', () => {
    expect(attendanceTab([], '10 No.').values[1]?.[0]).toMatch(/No attendance/);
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
