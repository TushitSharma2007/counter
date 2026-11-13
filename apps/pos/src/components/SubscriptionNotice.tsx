import { brand } from '@repo/config/brand';
import type { Subscription } from '@repo/db';
import { cx, Icon } from '@repo/ui';
import { CalendarClock, Lock } from 'lucide-react';

const date = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const day = (iso: string) => date.format(new Date(`${iso}T00:00:00Z`));

const contact = brand.support.phone
  ? `Call ${brand.support.name} on ${brand.support.phone} to renew.`
  : `Contact ${brand.support.name} to renew.`;

/** Shown on My outlets when the subscription is about to end, has ended, or has locked. */
export function SubscriptionNotice({ subscription }: { subscription: Subscription | undefined }) {
  if (!subscription?.endsOn) return null;
  const { state, endsOn, graceUntil, daysLeft } = subscription;
  if (state === 'active' && (daysLeft ?? 99) > 7) return null;

  const locked = state === 'locked';
  const title =
    state === 'active'
      ? daysLeft === 0
        ? 'Your subscription ends today'
        : `Your subscription ends on ${day(endsOn)}`
      : state === 'grace'
        ? `Your subscription ended on ${day(endsOn)}`
        : 'Menu, staff and reports are locked';
  const body =
    state === 'active'
      ? `Renew before then to keep everything open. ${contact}`
      : state === 'grace'
        ? `Menu, staff and reports lock after ${day(graceUntil ?? endsOn)}. Billing keeps working. ${contact}`
        : `Your subscription ended on ${day(endsOn)}. Billing at your outlets still works. ${contact}`;

  return (
    <section
      role={locked ? 'alert' : 'status'}
      className={cx(
        'flex items-start gap-3 rounded-lg border p-4',
        locked ? 'border-danger/40 bg-danger-soft' : 'border-warning/40 bg-warning-soft',
      )}
    >
      <Icon
        icon={locked ? Lock : CalendarClock}
        size={22}
        className={cx('mt-0.5 shrink-0', locked ? 'text-danger' : 'text-warning')}
      />
      <div>
        <p className="font-semibold">{title}</p>
        <p className="text-sm text-ink-2">{body}</p>
      </div>
    </section>
  );
}
