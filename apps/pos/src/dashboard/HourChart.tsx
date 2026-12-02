import type { SalesSummary } from '@repo/db';
import { cx, formatINR } from '@repo/ui';
import { useState } from 'react';

const label = (hour: number) => {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${String(h)}${hour < 12 ? ' am' : ' pm'}`;
};
const span = (hour: number) => `${label(hour)} – ${label((hour + 1) % 24)}`;

/**
 * Bills per hour, as single-hue bars from opening to closing. Tap or hover a bar to read it;
 * the same numbers are in a table for screen readers.
 */
export function HourChart({
  byHour,
  dayCloseHour,
}: {
  byHour: SalesSummary['byHour'];
  /** The business day starts here (e.g. 4 am), so after-midnight sales sit at the end. */
  dayCloseHour: number;
}) {
  const [active, setActive] = useState<number>();
  // Hours in business-day order, from the first sale (or 8 am) to the last (or 10 pm).
  const order = (h: number) => (h - dayCloseHour + 24) % 24;
  const seen = byHour.map((b) => order(b.hour));
  const from = Math.min(order(8), ...seen);
  const to = Math.max(order(22), ...seen);
  const hours = Array.from({ length: to - from + 1 }, (_, i) => (from + i + dayCloseHour) % 24);
  const find = (h: number) => byHour.find((b) => b.hour === h);
  const max = Math.max(1, ...byHour.map((b) => b.bills));
  const shown = active === undefined ? undefined : find(active);
  const busiest = byHour.reduce<SalesSummary['byHour'][number] | undefined>(
    (best, b) => (!best || b.bills > best.bills ? b : best),
    undefined,
  );

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex min-h-10 items-baseline justify-between gap-3">
        <span className="font-semibold">Bills per hour</span>
        <span className="num text-right text-sm text-ink-2" aria-live="polite">
          {active !== undefined
            ? `${span(active)} · ${String(shown?.bills ?? 0)} ${shown?.bills === 1 ? 'bill' : 'bills'} · ${formatINR(shown?.salesPaise ?? 0)}`
            : busiest
              ? `Busiest ${span(busiest.hour)} · ${String(busiest.bills)} ${busiest.bills === 1 ? 'bill' : 'bills'}`
              : 'No bills yet'}
        </span>
      </figcaption>
      <div
        aria-hidden
        className="flex h-32 items-end gap-0.5 border-b border-line-strong"
        onMouseLeave={() => {
          setActive(undefined);
        }}
      >
        {hours.map((h) => {
          const bills = find(h)?.bills ?? 0;
          return (
            <button
              key={h}
              type="button"
              tabIndex={-1}
              onMouseEnter={() => {
                setActive(h);
              }}
              onClick={() => {
                setActive(active === h ? undefined : h);
              }}
              className="flex h-full min-w-0 flex-1 items-end"
            >
              <span
                className={cx(
                  'block w-full rounded-t-[4px] transition-opacity duration-100',
                  bills === 0 ? 'bg-line' : 'bg-accent',
                  active !== undefined && active !== h && 'opacity-40',
                )}
                style={{ height: bills === 0 ? 2 : `${String(Math.max(6, (bills / max) * 100))}%` }}
              />
            </button>
          );
        })}
      </div>
      <div aria-hidden className="flex text-xs text-ink-3">
        {hours.map((h, i) => (
          <span key={h} className="min-w-0 flex-1 text-center">
            {i % 3 === 0 ? label(h).replace(' ', '') : ''}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Bills and sales per hour</caption>
        <thead>
          <tr>
            <th>Hour</th>
            <th>Bills</th>
            <th>Sales</th>
          </tr>
        </thead>
        <tbody>
          {byHour.map((b) => (
            <tr key={b.hour}>
              <td>{span(b.hour)}</td>
              <td>{b.bills}</td>
              <td>{formatINR(b.salesPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
