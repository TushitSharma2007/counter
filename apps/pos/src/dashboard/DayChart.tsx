import type { DashboardRange } from '@repo/db';
import { cx, formatINR } from '@repo/ui';
import { useState } from 'react';

const short = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const long = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const at = (day: string) => new Date(`${day}T00:00:00Z`);

/**
 * Sales per day as single-hue bars. Days inside the chosen run are in the accent; the days
 * before it (shown so a short run still has a trend) are quieter. Hover or tap a bar to read it;
 * the numbers are also in a table for screen readers.
 */
export function DayChart({ byDay, from }: { byDay: DashboardRange['byDay']; from: string }) {
  const [active, setActive] = useState<string>();
  const max = Math.max(1, ...byDay.map((d) => d.salesPaise));
  const shown = byDay.find((d) => d.day === active);
  const best = byDay
    .filter((d) => d.day >= from)
    .reduce<DashboardRange['byDay'][number] | undefined>(
      (top, d) => (!top || d.salesPaise > top.salesPaise ? d : top),
      undefined,
    );
  const every = Math.ceil(byDay.length / 8);

  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex min-h-10 items-baseline justify-between gap-3">
        <span className="font-semibold">Sales by day</span>
        <span className="num text-right text-sm text-ink-2" aria-live="polite">
          {shown
            ? `${long.format(at(shown.day))} · ${formatINR(shown.salesPaise)} · ${String(shown.bills)} ${shown.bills === 1 ? 'bill' : 'bills'}`
            : best && best.salesPaise > 0
              ? `Best ${long.format(at(best.day))} · ${formatINR(best.salesPaise)}`
              : 'No bills yet'}
        </span>
      </figcaption>
      <div
        aria-hidden
        className="flex h-40 items-end gap-0.5 border-b border-line-strong"
        onMouseLeave={() => {
          setActive(undefined);
        }}
      >
        {byDay.map((d) => (
          <button
            key={d.day}
            type="button"
            tabIndex={-1}
            onMouseEnter={() => {
              setActive(d.day);
            }}
            onClick={() => {
              setActive(active === d.day ? undefined : d.day);
            }}
            className="flex h-full min-w-0 flex-1 items-end"
          >
            <span
              className={cx(
                'block w-full rounded-t-[4px] transition-opacity duration-100',
                d.salesPaise === 0 ? 'bg-line' : d.day >= from ? 'bg-accent' : 'bg-line-strong',
                active !== undefined && active !== d.day && 'opacity-40',
              )}
              style={{
                height:
                  d.salesPaise === 0 ? 2 : `${String(Math.max(4, (d.salesPaise / max) * 100))}%`,
              }}
            />
          </button>
        ))}
      </div>
      <div aria-hidden className="flex text-xs text-ink-3">
        {byDay.map((d, i) => (
          <span key={d.day} className="min-w-0 flex-1 text-center whitespace-nowrap">
            {(byDay.length - 1 - i) % every === 0 ? short.format(at(d.day)) : ''}
          </span>
        ))}
      </div>
      <table className="sr-only">
        <caption>Sales and bills per day</caption>
        <thead>
          <tr>
            <th>Day</th>
            <th>Bills</th>
            <th>Sales</th>
          </tr>
        </thead>
        <tbody>
          {byDay.map((d) => (
            <tr key={d.day}>
              <td>{long.format(at(d.day))}</td>
              <td>{d.bills}</td>
              <td>{formatINR(d.salesPaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
