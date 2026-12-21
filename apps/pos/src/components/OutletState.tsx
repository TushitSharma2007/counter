// Whether an outlet is open right now, from its drawers: open since (and how late), closed at,
// not open yet (amber once its opening time has passed), or locked by the owner.
import type { OutletNow } from '@repo/db';
import { StatusPill } from '@repo/ui';
import { clockLabel, clockMinutes, istMinutes } from '../lib/clock.ts';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const at = (iso: string) => time.format(new Date(iso));
const day = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });

export function OutletState({ o }: { o: OutletNow }) {
  if (o.lockedAt)
    return (
      <StatusPill tone="danger" className="!h-7">
        Locked
      </StatusPill>
    );
  const old = o.oldDrawers[0];
  if (old && o.openDrawers === 0)
    return (
      <StatusPill tone="danger" className="!h-7">
        {old.day ? `Not closed since ${day.format(new Date(`${old.day}T12:00:00+05:30`))}` : 'Not closed'}
      </StatusPill>
    );
  if (o.openDrawers > 0 && o.openedAt) {
    const late = o.opensAt !== null ? istMinutes(o.openedAt) - clockMinutes(o.opensAt) : 0;
    return (
      <StatusPill tone="success" className="!h-7">
        Open since {at(o.openedAt)}
        {late > 0 ? `, ${String(late)} min late` : ''}
      </StatusPill>
    );
  }
  if (o.closedAt)
    return (
      <StatusPill tone="neutral" className="!h-7">
        Closed at {at(o.closedAt)}
      </StatusPill>
    );
  const due = o.opensAt !== null && istMinutes(new Date().toISOString()) > clockMinutes(o.opensAt);
  return (
    <StatusPill tone={due ? 'warning' : 'neutral'} className="!h-7">
      {due && o.opensAt ? `Not open yet (opens ${clockLabel(o.opensAt)})` : 'Not open yet'}
    </StatusPill>
  );
}
