import type { PaymentMethod, Subscription, SubscriptionState } from '@repo/db/hq';
import type { StatusTone } from '@repo/ui';

/** Today's date in India, as YYYY-MM-DD. */
export function todayIst(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
}

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * The last day of a period that starts on `start` and runs `months` months: 13 Nov + 1 month
 * ends on 12 Dec. Month ends clamp (31 Jan + 1 month ends on 28 Feb).
 */
export function periodEnd(start: string, months: number): string {
  const [y = 0, m = 1, d = 1] = start.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return addDays(target.toISOString().slice(0, 10), -1);
}

const dateFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
export const formatDate = (iso: string) =>
  dateFmt.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

const relative = new Intl.RelativeTimeFormat('en-IN', { numeric: 'auto' });
/** "today", "3 days ago", "2 months ago". */
export function since(isoTime: string, now = Date.now()): string {
  const days = Math.round((Date.parse(isoTime) - now) / 86_400_000);
  if (Math.abs(days) < 30) return relative.format(days, 'day');
  return relative.format(Math.round(days / 30), 'month');
}

export const STATE: Record<SubscriptionState, { label: string; tone: StatusTone }> = {
  active: { label: 'Active', tone: 'success' },
  grace: { label: 'In grace', tone: 'warning' },
  locked: { label: 'Locked', tone: 'danger' },
  none: { label: 'No subscription', tone: 'neutral' },
};

/** One line about where a subscription stands. */
export function subscriptionLine(s: Subscription): string {
  if (s.state === 'none' || !s.endsOn) return 'No period set up. Nothing locks until you add one.';
  if (s.state === 'active') {
    const left = s.daysLeft ?? 0;
    return `Runs till ${formatDate(s.endsOn)} · ${left === 0 ? 'last day today' : `${String(left)} ${left === 1 ? 'day' : 'days'} left`}`;
  }
  if (s.state === 'grace') {
    return `Ended ${formatDate(s.endsOn)} · back office locks after ${formatDate(s.graceUntil ?? s.endsOn)}`;
  }
  return `Ended ${formatDate(s.endsOn)} · back office locked since ${formatDate(addDays(s.graceUntil ?? s.endsOn, 1))}`;
}

export const METHOD_LABEL: Record<PaymentMethod, string> = {
  upi: 'UPI',
  bank: 'Bank transfer',
  cash: 'Cash',
  card: 'Card',
  cheque: 'Cheque',
  other: 'Other',
};

export const MODULE_LABEL: Record<string, string> = {
  pos: 'Billing (POS)',
  multi_outlet: 'Multiple outlets',
  loyalty: 'Loyalty card',
  inventory: 'Inventory',
};

/** A wa.me link with the set-up message, to the owner's number when there is one. */
export function whatsAppSetup(
  link: string,
  ownerName: string,
  cafeName: string,
  phone?: string | null,
): string {
  const text = `Hi ${ownerName}, your ${cafeName} account on Counter is ready. Open this link to set your password (it works once):\n${link}`;
  const to = phone ? phone.replace(/\D/g, '').replace(/^(?!91)(\d{10})$/, '91$1') : '';
  return `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
}
