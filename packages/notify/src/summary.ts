// The daily summary: what public.daily_summary returns, laid out once as sections, then rendered
// for Telegram (its HTML subset), email (HTML and plain text) and the app's preview. Pure, so the
// edge function (Deno) and the POS share it. No emoji anywhere (CLAUDE.md §9).
import { z } from 'zod';
import { brand } from '../../config/src/brand.ts';

const paise = z.number().int();

export const DailySummary = z.object({
  orgName: z.string(),
  day: z.iso.date(),
  salesPaise: paise,
  bills: z.number().int(),
  lastWeekSalesPaise: paise,
  voids: z.number().int(),
  voidPaise: paise,
  discountPaise: paise,
  payments: z.object({
    cash: paise,
    upi: paise,
    card: paise,
    due: paise,
    advance: paise,
    online: paise.default(0),
  }),
  duesReceivedPaise: paise,
  expensesPaise: paise,
  outlets: z.array(z.object({ name: z.string(), salesPaise: paise, bills: z.number().int() })),
  topItems: z.array(z.object({ name: z.string(), qty: z.number().int(), salesPaise: paise })),
  drawers: z.array(
    z.object({
      outletName: z.string(),
      deviceCode: z.string(),
      closed: z.boolean(),
      cashDifferencePaise: paise.nullable(),
      upiDifferencePaise: paise.nullable(),
      cardDifferencePaise: paise.nullable(),
    }),
  ),
  lowStock: z.array(
    z.object({ outletName: z.string(), name: z.string(), qty: z.number(), unit: z.string() }),
  ),
  /** Free loyalty rewards given on bills. */
  rewards: z.number().int().default(0),
  /** Outlets with a sales target: the day against its target, and the week so far if set. */
  targets: z
    .array(
      z.object({
        outletName: z.string(),
        weekTargetPaise: paise.nullable().default(null),
        dayTargetPaise: paise,
        salesPaise: paise,
        weekSalesPaise: paise,
      }),
    )
    .default([]),
  /** Outlets with a set opening or closing time: when the day opened and closed. */
  timings: z
    .array(
      z.object({
        outletName: z.string(),
        openedAt: z.string(),
        lateMinutes: z.number().int().nullable(),
        closedAt: z.string().nullable(),
        closeMinutes: z.number().int().nullable(),
      }),
    )
    .default([]),
});
export type DailySummary = z.infer<typeof DailySummary>;

export type Tone = 'good' | 'bad';
export interface Row {
  label: string;
  value: string;
  tone?: Tone;
}
export interface Section {
  heading: string;
  rows: Row[];
}
export interface SummaryLayout {
  title: string;
  /** "Mon, 7 Dec 2026" */
  dayLabel: string;
  headline: string;
  /** Against the same weekday last week, when there was one. */
  trend: string | null;
  sections: Section[];
}

const rupees = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});
const rupeesPaise = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
});
const count = new Intl.NumberFormat('en-IN');
const dayParts = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

/** "Mon, 7 Dec 2026", the same on every runtime (ICU versions differ on commas). */
function dayLabel(date: Date): string {
  const part = (type: Intl.DateTimeFormatPartTypes) =>
    dayParts.formatToParts(date).find((p) => p.type === type)?.value ?? '';
  return `${part('weekday')}, ${part('day')} ${part('month')} ${part('year')}`;
}
const weekdayFmt = new Intl.DateTimeFormat('en-IN', { weekday: 'long', timeZone: 'UTC' });

/** ₹42,350, or ₹149.50 when there are paise. */
export function inr(p: number): string {
  return (p % 100 === 0 ? rupees : rupeesPaise).format(p / 100);
}

/** "Matches", "₹9 short", "₹10 over". */
export function differenceText(p: number): string {
  if (p === 0) return 'Matches';
  return `${inr(Math.abs(p))} ${p < 0 ? 'short' : 'over'}`;
}

const UNIT: Record<string, string> = { g: 'g', ml: 'ml', pc: 'pcs' };

function stockQty(qty: number, unit: string): string {
  if (unit === 'g' && Math.abs(qty) >= 1000) return `${count.format(qty / 1000)} kg`;
  if (unit === 'ml' && Math.abs(qty) >= 1000) return `${count.format(qty / 1000)} L`;
  return `${count.format(qty)} ${UNIT[unit] ?? unit}`;
}

const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/** "12 min", "1 h 5 min". */
function minutes(m: number): string {
  const a = Math.abs(m);
  if (a < 60) return `${String(a)} min`;
  return a % 60 === 0
    ? `${String(Math.floor(a / 60))} h`
    : `${String(Math.floor(a / 60))} h ${String(a % 60)} min`;
}

/** "Opened 9:12 am, 12 min late · closed 10:50 pm, on time". */
function timingRow(t: DailySummary['timings'][number]): Row {
  let opened = `Opened ${clock.format(new Date(t.openedAt))}`;
  if (t.lateMinutes !== null) {
    opened += t.lateMinutes > 0 ? `, ${minutes(t.lateMinutes)} late` : ', on time';
  }
  let closed = 'still open';
  if (t.closedAt) {
    closed = `closed ${clock.format(new Date(t.closedAt))}`;
    if (t.closeMinutes !== null) {
      closed +=
        t.closeMinutes === 0
          ? ', on time'
          : `, ${minutes(t.closeMinutes)} ${t.closeMinutes < 0 ? 'early' : 'late'}`;
    }
  }
  const row: Row = { label: t.outletName, value: `${opened} · ${closed}` };
  if ((t.lateMinutes ?? 0) > 0 || (t.closeMinutes ?? 0) < 0) return { ...row, tone: 'bad' };
  return row;
}

function tone(p: number | null): Tone | undefined {
  if (p === null) return undefined;
  return p < 0 ? 'bad' : p === 0 ? 'good' : undefined;
}

export function layoutSummary(s: DailySummary): SummaryLayout {
  const date = new Date(`${s.day}T00:00:00Z`);
  // To the rupee: an average bill of ₹135.74 reads better as ₹136.
  const average = s.bills > 0 ? Math.round(s.salesPaise / s.bills / 100) * 100 : 0;
  let trend: string | null = null;
  if (s.lastWeekSalesPaise > 0) {
    const change = Math.round(((s.salesPaise - s.lastWeekSalesPaise) / s.lastWeekSalesPaise) * 100);
    const weekday = weekdayFmt.format(date);
    trend =
      change === 0
        ? `About the same as last ${weekday} (${inr(s.lastWeekSalesPaise)})`
        : `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change)}% on last ${weekday} (${inr(s.lastWeekSalesPaise)})`;
  }

  const sections: Section[] = [];
  const open = s.outlets.filter((o) => o.bills > 0 || s.outlets.length <= 6);
  if (s.outlets.length > 1) {
    sections.push({
      heading: 'Outlets',
      rows: open.map((o) => ({
        label: o.name,
        value: `${inr(o.salesPaise)} · ${count.format(o.bills)} ${o.bills === 1 ? 'bill' : 'bills'}`,
      })),
    });
  }

  const p = s.payments;
  const pay: Row[] = [
    { label: 'Cash', value: inr(p.cash) },
    { label: 'UPI', value: inr(p.upi) },
    { label: 'Card', value: inr(p.card) },
  ];
  if (p.online > 0) pay.push({ label: 'Zomato and Swiggy', value: inr(p.online) });
  if (p.due > 0) pay.push({ label: 'On due', value: inr(p.due) });
  if (p.advance > 0) pay.push({ label: 'From advances', value: inr(p.advance) });
  if (s.duesReceivedPaise > 0)
    pay.push({ label: 'Dues received', value: inr(s.duesReceivedPaise) });
  sections.push({ heading: 'Payments', rows: pay });

  if (s.drawers.length > 0) {
    sections.push({
      heading: 'Day close',
      rows: s.drawers.map((d) => {
        const label = `${d.outletName} · ${d.deviceCode}`;
        if (!d.closed || d.cashDifferencePaise === null) return { label, value: 'Still open' };
        const parts = [`Cash ${differenceText(d.cashDifferencePaise).toLowerCase()}`];
        if (d.upiDifferencePaise !== null) {
          parts.push(`UPI ${differenceText(d.upiDifferencePaise).toLowerCase()}`);
        }
        if (d.cardDifferencePaise !== null) {
          parts.push(`card ${differenceText(d.cardDifferencePaise).toLowerCase()}`);
        }
        const worst = Math.min(
          d.cashDifferencePaise,
          d.upiDifferencePaise ?? 0,
          d.cardDifferencePaise ?? 0,
        );
        const row: Row = { label, value: parts.join(', ') };
        const t = tone(worst);
        return t ? { ...row, tone: t } : row;
      }),
    });
  }

  if (s.targets.length > 0) {
    const pct = (a: number, b: number) => (b > 0 ? Math.floor((a / b) * 100) : 0);
    sections.push({
      heading: 'Target',
      rows: s.targets.map((t) => {
        const day = pct(t.salesPaise, t.dayTargetPaise);
        return {
          label: t.outletName,
          value:
            t.weekTargetPaise === null
              ? `${String(day)}% of ${inr(t.dayTargetPaise)}`
              : `${String(day)}% of ${inr(t.dayTargetPaise)} · week ${String(pct(t.weekSalesPaise, t.weekTargetPaise))}% of ${inr(t.weekTargetPaise)}`,
          tone: day >= 100 ? 'good' : 'bad',
        };
      }),
    });
  }

  if (s.timings.length > 0) {
    sections.push({ heading: 'Opening and closing', rows: s.timings.map(timingRow) });
  }

  if (s.topItems.length > 0) {
    sections.push({
      heading: 'Top items',
      rows: s.topItems.map((i) => ({
        label: i.name,
        value: `${count.format(i.qty)} · ${inr(i.salesPaise)}`,
      })),
    });
  }

  const also: Row[] = [];
  if (s.discountPaise > 0) also.push({ label: 'Discounts', value: inr(s.discountPaise) });
  if (s.voids > 0) {
    also.push({
      label: s.voids === 1 ? '1 void' : `${count.format(s.voids)} voids`,
      value: inr(s.voidPaise),
      tone: 'bad',
    });
  }
  if (s.expensesPaise > 0) also.push({ label: 'Expenses', value: inr(s.expensesPaise) });
  if (s.rewards > 0) {
    also.push({ label: 'Free rewards given', value: count.format(s.rewards) });
  }
  if (also.length > 0) sections.push({ heading: 'Also', rows: also });

  if (s.lowStock.length > 0) {
    sections.push({
      heading: 'Low stock',
      rows: s.lowStock.map((l) => ({
        label: s.outlets.length > 1 ? `${l.name} · ${l.outletName}` : l.name,
        value: stockQty(l.qty, l.unit),
        tone: 'bad',
      })),
    });
  }

  return {
    title: s.orgName,
    dayLabel: dayLabel(date),
    headline:
      s.bills === 0
        ? 'No bills this day'
        : `${inr(s.salesPaise)} from ${count.format(s.bills)} ${s.bills === 1 ? 'bill' : 'bills'} · average ${inr(average)}`,
    trend,
    sections,
  };
}

/** Telegram allows only a few tags, and &, < and > must be escaped. */
function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** One message for Telegram (parse_mode HTML), well under its 4,096-character limit. */
export function summaryTelegram(s: DailySummary): string {
  const l = layoutSummary(s);
  const lines = [`<b>${esc(l.title)}</b> · ${esc(l.dayLabel)}`, `<b>${esc(l.headline)}</b>`];
  if (l.trend) lines.push(esc(l.trend));
  for (const section of l.sections) {
    lines.push('', `<b>${esc(section.heading)}</b>`);
    for (const r of section.rows) lines.push(`${esc(r.label)}: ${esc(r.value)}`);
  }
  const text = lines.join('\n');
  return text.length > 4000 ? `${text.slice(0, 3990)}…` : text;
}

/** The same, as plain text: the email's text part and the app's preview. */
export function summaryText(s: DailySummary): string {
  const l = layoutSummary(s);
  const lines = [`${l.title} · ${l.dayLabel}`, l.headline];
  if (l.trend) lines.push(l.trend);
  for (const section of l.sections) {
    lines.push('', section.heading.toUpperCase());
    for (const r of section.rows) lines.push(`${r.label}: ${r.value}`);
  }
  return lines.join('\n');
}

const INK = '#1f1a17';
const INK_2 = '#6b625b';
const LINE = '#e4dcd2';
const PAPER = '#f6f1ea';
const SURFACE = '#fffdf9';
const TONE: Record<Tone, string> = { good: '#2f6b45', bad: '#a23b2a' };

/** Subject, HTML and text for email. Tables and inline styles, so every mail app shows it. */
export function summaryEmail(s: DailySummary): { subject: string; html: string; text: string } {
  const l = layoutSummary(s);
  const subject =
    s.bills === 0
      ? `${l.title} · ${l.dayLabel}: no bills`
      : `${l.title} · ${l.dayLabel}: ${inr(s.salesPaise)} from ${count.format(s.bills)} bills`;
  const font = `font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif`;
  const sections = l.sections
    .map(
      (section) => `
      <tr><td colspan="2" style="padding:20px 0 6px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:${INK_2};border-bottom:1px solid ${LINE}">${esc(section.heading)}</td></tr>
      ${section.rows
        .map(
          (r) => `<tr>
        <td style="padding:8px 12px 8px 0;border-bottom:1px solid ${LINE};color:${INK}">${esc(r.label)}</td>
        <td align="right" style="padding:8px 0;border-bottom:1px solid ${LINE};font-variant-numeric:tabular-nums;white-space:nowrap;color:${r.tone ? TONE[r.tone] : INK}">${esc(r.value)}</td>
      </tr>`,
        )
        .join('')}`,
    )
    .join('');
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${PAPER};${font}">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${PAPER}"><tr><td align="center" style="padding:24px 12px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:${SURFACE};border:1px solid ${LINE};border-radius:8px">
      <tr><td style="padding:24px 24px 8px">
        <p style="margin:0;font-size:14px;color:${INK_2}">${esc(l.dayLabel)}</p>
        <h1 style="margin:4px 0 0;font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:600;color:${INK}">${esc(l.title)}</h1>
        <p style="margin:12px 0 0;font-size:18px;font-weight:600;color:${INK};font-variant-numeric:tabular-nums">${esc(l.headline)}</p>
        ${l.trend ? `<p style="margin:4px 0 0;font-size:14px;color:${INK_2}">${esc(l.trend)}</p>` : ''}
      </td></tr>
      <tr><td style="padding:0 24px 24px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:15px">${sections}</table>
      </td></tr>
    </table>
    <p style="margin:16px 0 0;font-size:12px;color:${INK_2}">Sent once a day by ${esc(brand.pos.name)}. The owner can change the time or stop it under Daily summary.</p>
  </td></tr></table>
</body></html>`;
  return { subject, html, text: summaryText(s) };
}
