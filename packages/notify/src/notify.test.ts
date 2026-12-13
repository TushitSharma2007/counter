import { describe, expect, it } from 'vitest';
import { brevoAdapter, emailFromEnv, resendAdapter } from './email.ts';
import { currentDay, dueDay, hourLabel, sendAt } from './schedule.ts';
import {
  DailySummary,
  differenceText,
  inr,
  layoutSummary,
  summaryEmail,
  summaryTelegram,
  summaryText,
} from './summary.ts';
import { startCode, telegramLink, webhookSecret } from './telegram.ts';

const ist = (local: string) => new Date(`${local}+05:30`);

describe('when a summary goes out', () => {
  it('sends an evening hour on the same day', () => {
    expect(sendAt('2026-12-07', 23, 4)).toEqual(ist('2026-12-07T23:00:00'));
  });

  it('sends a morning hour the morning after', () => {
    expect(sendAt('2026-12-07', 9, 4)).toEqual(ist('2026-12-08T09:00:00'));
  });

  it('sends an hour before day close after midnight', () => {
    expect(sendAt('2026-12-07', 1, 4)).toEqual(ist('2026-12-08T01:00:00'));
  });

  it('is due from its hour, and a late run still sends it', () => {
    expect(dueDay(ist('2026-12-07T22:59:00'), 23, 4)).toBeNull();
    expect(dueDay(ist('2026-12-07T23:05:00'), 23, 4)).toBe('2026-12-07');
    expect(dueDay(ist('2026-12-08T02:30:00'), 23, 4)).toBe('2026-12-07');
    expect(dueDay(ist('2026-12-08T11:30:00'), 23, 4)).toBeNull();
    expect(dueDay(ist('2026-12-08T09:10:00'), 9, 4)).toBe('2026-12-07');
    expect(dueDay(ist('2026-12-08T01:20:00'), 1, 4)).toBe('2026-12-07');
  });

  it('knows the day a send right now covers', () => {
    expect(currentDay(ist('2026-12-08T02:00:00'), 4)).toBe('2026-12-07');
    expect(currentDay(ist('2026-12-08T10:00:00'), 4)).toBe('2026-12-08');
  });

  it('names hours the way people say them', () => {
    expect([0, 9, 12, 23].map(hourLabel)).toEqual(['12 midnight', '9 am', '12 noon', '11 pm']);
  });
});

const day: DailySummary = DailySummary.parse({
  orgName: 'Demo Coffee Co. <Bhopal>',
  day: '2026-12-07',
  salesPaise: 4_235_000,
  bills: 312,
  lastWeekSalesPaise: 3_921_300,
  voids: 2,
  voidPaise: 29_800,
  discountPaise: 42_000,
  payments: { cash: 1_200_000, upi: 2_500_000, card: 300_000, due: 35_000, advance: 200_000 },
  duesReceivedPaise: 14_900,
  expensesPaise: 125_000,
  outlets: [
    { name: 'Arera Colony', salesPaise: 1_820_000, bills: 140 },
    { name: 'MP Nagar', salesPaise: 1_515_000, bills: 102 },
    { name: 'New Market', salesPaise: 900_000, bills: 70 },
  ],
  topItems: [{ name: 'Cold Coffee', qty: 48, salesPaise: 715_200 }],
  drawers: [
    {
      outletName: 'Arera Colony',
      deviceCode: 'T1',
      closed: true,
      cashDifferencePaise: -900,
      upiDifferencePaise: 0,
      cardDifferencePaise: null,
    },
    {
      outletName: 'MP Nagar',
      deviceCode: 'T1',
      closed: false,
      cashDifferencePaise: null,
      upiDifferencePaise: null,
      cardDifferencePaise: null,
    },
  ],
  lowStock: [{ outletName: 'Arera Colony', name: 'Milk', qty: 2000, unit: 'ml' }],
});

describe('the summary', () => {
  it('formats rupees the Indian way', () => {
    expect(inr(4_235_000)).toBe('₹42,350');
    expect(inr(14_950)).toBe('₹149.50');
    expect(inr(1_00_00_000_00)).toBe('₹1,00,00,000');
    expect(differenceText(-900)).toBe('₹9 short');
  });

  it('leads with sales, bills, the average and last week', () => {
    const l = layoutSummary(day);
    expect(l.dayLabel).toBe('Mon, 7 Dec 2026');
    expect(l.headline).toBe('₹42,350 from 312 bills · average ₹136');
    expect(l.trend).toBe('Up 8% on last Monday (₹39,213)');
  });

  it('shows each drawer’s close, flagging a short one', () => {
    const close = layoutSummary(day).sections.find((s) => s.heading === 'Day close');
    expect(close?.rows).toEqual([
      { label: 'Arera Colony · T1', value: 'Cash ₹9 short, UPI matches', tone: 'bad' },
      { label: 'MP Nagar · T1', value: 'Still open' },
    ]);
  });

  it('lists dues and advances only when there were any', () => {
    const pay = layoutSummary(day).sections.find((s) => s.heading === 'Payments');
    expect(pay?.rows.map((r) => r.label)).toEqual([
      'Cash',
      'UPI',
      'Card',
      'On due',
      'From advances',
      'Dues received',
    ]);
    const quiet = layoutSummary({
      ...day,
      payments: { ...day.payments, due: 0, advance: 0 },
      duesReceivedPaise: 0,
    }).sections.find((s) => s.heading === 'Payments');
    expect(quiet?.rows).toHaveLength(3);
  });

  it('counts free loyalty rewards given, only when there were any', () => {
    const also = (s: typeof day) =>
      layoutSummary(s).sections.find((x) => x.heading === 'Also')?.rows ?? [];
    expect(also(day).some((r) => r.label === 'Free rewards given')).toBe(false);
    expect(also({ ...day, rewards: 3 })).toContainEqual({
      label: 'Free rewards given',
      value: '3',
    });
  });

  it('measures each outlet against its target, short in red', () => {
    const rows = layoutSummary({
      ...day,
      targets: [
        {
          outletName: 'Arera Colony',
          weekTargetPaise: 7000000,
          dayTargetPaise: 1000000,
          salesPaise: 850000,
          weekSalesPaise: 2050000,
        },
      ],
    }).sections.find((x) => x.heading === 'Target')?.rows;
    expect(rows).toEqual([
      {
        label: 'Arera Colony',
        value: '85% of ₹10,000 · week 29% of ₹70,000',
        tone: 'bad',
      },
    ]);
  });

  it('says when each outlet opened and closed, late or early in red', () => {
    const rows = (s: typeof day) =>
      layoutSummary(s).sections.find((x) => x.heading === 'Opening and closing')?.rows;
    expect(rows(day)).toBeUndefined();
    expect(
      rows({
        ...day,
        timings: [
          {
            outletName: 'Arera Colony',
            openedAt: '2026-12-01T03:42:40+00:00',
            lateMinutes: 12,
            closedAt: '2026-12-01T17:20:00+00:00',
            closeMinutes: -10,
          },
          {
            outletName: 'MP Nagar',
            openedAt: '2026-12-01T03:20:00+00:00',
            lateMinutes: 0,
            closedAt: null,
            closeMinutes: null,
          },
        ],
      }),
    ).toEqual([
      {
        label: 'Arera Colony',
        value: 'Opened 9:12 am, 12 min late · closed 10:50 pm, 10 min early',
        tone: 'bad',
      },
      { label: 'MP Nagar', value: 'Opened 8:50 am, on time · still open' },
    ]);
  });

  it('says so on a day with no bills', () => {
    expect(layoutSummary({ ...day, bills: 0, salesPaise: 0 }).headline).toBe('No bills this day');
  });

  it('escapes names for Telegram and stays short', () => {
    const t = summaryTelegram(day);
    expect(t).toContain('<b>Demo Coffee Co. &lt;Bhopal&gt;</b> · Mon, 7 Dec 2026');
    expect(t).toContain('Milk · Arera Colony: 2 L');
    expect(t.length).toBeLessThan(4096);
  });

  it('makes an email with a subject, HTML and text', () => {
    const e = summaryEmail(day);
    expect(e.subject).toBe('Demo Coffee Co. <Bhopal> · Mon, 7 Dec 2026: ₹42,350 from 312 bills');
    expect(e.html).toContain('Demo Coffee Co. &lt;Bhopal&gt;');
    expect(e.html).not.toContain('<Bhopal>');
    expect(e.text).toBe(summaryText(day));
    expect(e.text).toContain('TOP ITEMS\nCold Coffee: 48 · ₹7,152');
  });

  it('has no emoji', () => {
    const all = `${summaryTelegram(day)}${summaryEmail(day).html}`;
    expect(/\p{Extended_Pictographic}/u.test(all)).toBe(false);
  });
});

describe('Telegram', () => {
  it('reads the code from /start, and nothing else', () => {
    expect(startCode('/start 0123456789abcdef01234567')).toBe('0123456789abcdef01234567');
    expect(startCode('/start@CounterBot 0123456789abcdef01234567')).toBe(
      '0123456789abcdef01234567',
    );
    expect(startCode('/start')).toBeNull();
    expect(startCode('/start hello')).toBeNull();
  });

  it('makes the link and a stable webhook secret', async () => {
    expect(telegramLink('CounterBot', 'abc')).toBe('https://t.me/CounterBot?start=abc');
    const secret = await webhookSecret('123:ABC');
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(await webhookSecret('123:ABC')).toBe(secret);
    expect(await webhookSecret('123:ABD')).not.toBe(secret);
  });
});

describe('email adapters', () => {
  const message = { to: 'owner@example.com', subject: 'S', html: '<p>H</p>', text: 'T' };
  const from = { email: 'summary@example.com', name: 'Counter' };

  it('sends through Brevo', async () => {
    const calls: [string, RequestInit][] = [];
    const fake = ((url: string, init: RequestInit) => {
      calls.push([url, init]);
      return Promise.resolve(new Response('{}', { status: 201 }));
    }) as unknown as typeof fetch;
    await brevoAdapter('key', from, fake).send(message);
    expect(calls[0]?.[0]).toBe('https://api.brevo.com/v3/smtp/email');
    expect(JSON.parse(calls[0]?.[1].body as string)).toMatchObject({
      sender: from,
      to: [{ email: 'owner@example.com' }],
    });
  });

  it('reports a refused send', async () => {
    const fake = (() =>
      Promise.resolve(new Response('bad sender', { status: 403 }))) as unknown as typeof fetch;
    await expect(resendAdapter('key', from, fake).send(message)).rejects.toThrow(
      /Resend: HTTP 403/,
    );
  });

  it('picks the provider from whichever key is set', () => {
    const env = (vars: Record<string, string>) => (name: string) => vars[name];
    expect(emailFromEnv(env({}))).toBeNull();
    expect(emailFromEnv(env({ BREVO_API_KEY: 'k' }))).toBeNull();
    expect(emailFromEnv(env({ SUMMARY_FROM_EMAIL: 'a@b.co', RESEND_API_KEY: 'k' }))?.provider).toBe(
      'resend',
    );
    expect(
      emailFromEnv(env({ SUMMARY_FROM_EMAIL: 'a@b.co', RESEND_API_KEY: 'k', BREVO_API_KEY: 'k' }))
        ?.provider,
    ).toBe('brevo');
  });
});
