import { fetchCountDays, fetchStockReport, type StockLevel } from '@repo/db';
import { Button, cx, formatINR, Icon } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { ClipboardCheck } from 'lucide-react';
import { Ranked } from '../dashboard/Ranked.tsx';
import { db } from '../lib/db.ts';
import { shiftDay } from '../lib/range.ts';
import { formatQty } from '../lib/units.ts';
import { countCalendar, daysLeft, monthOf, USE_WINDOW } from './overview.ts';

const monthFmt = new Intl.DateTimeFormat('en-IN', { month: 'long', timeZone: 'UTC' });
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

/** Inventory at a glance for one outlet: what it's worth, counts this month, what runs out first. */
export function OverviewTab({
  outletId,
  outletName,
  today,
  stock,
  openOrders,
  onCount,
  onOpen,
}: {
  outletId: string;
  outletName: string;
  today: string;
  /** This outlet's stock. */
  stock: StockLevel[];
  openOrders: number;
  onCount: () => void;
  onOpen: (tab: 'stock' | 'orders' | 'report') => void;
}) {
  const month = monthOf(today);
  const counts = useQuery({
    queryKey: ['stock-report', 'count-days', outletId, month.from],
    enabled: outletId !== '',
    queryFn: () => fetchCountDays(db, { outletId, ...month }),
  });
  // The last 14 days give each material's daily use; the last 7 what was used and wasted.
  const use = useQuery({
    queryKey: ['stock-report', outletId, shiftDay(today, -(USE_WINDOW - 1)), today],
    enabled: outletId !== '',
    queryFn: () =>
      fetchStockReport(db, { outletId, from: shiftDay(today, -(USE_WINDOW - 1)), to: today }),
  });
  const week = useQuery({
    queryKey: ['stock-report', outletId, shiftDay(today, -6), today],
    enabled: outletId !== '',
    queryFn: () => fetchStockReport(db, { outletId, from: shiftDay(today, -6), to: today }),
  });

  const value = stock.reduce((s, r) => s + Math.max(0, r.valuePaise), 0);
  const low = stock.filter((s) => s.isLow && s.lowStockAt > 0 && s.qty > 0).length;
  const out = stock.filter((s) => s.qty <= 0 && (s.lowStockAt > 0 || s.lastAt !== null)).length;
  const weekRows = week.data ?? [];
  const usedPaise = weekRows.reduce((s, r) => s + r.soldCostPaise, 0);
  const wastedPaise = weekRows.reduce((s, r) => s + r.wastedCostPaise, 0);
  const calendar = countCalendar(today, counts.data ?? []);
  const counted = calendar.filter((d) => d.state === 'counted').length;
  const missed = calendar.filter((d) => d.state === 'missed').length;
  const soonest = daysLeft(use.data ?? [], stock).slice(0, 8);
  // Calendar rows start on Sunday, like the weekly target.
  const lead = asDate(month.from).getUTCDay();

  return (
    <div className="flex flex-col gap-6">
      <div className="grid grid-cols-2 overflow-hidden rounded-lg border border-line md:grid-cols-3 xl:grid-cols-6">
        <Cell label="Stock worth" value={formatINR(value)} note="At cost" />
        <Cell
          label="Running low"
          value={String(low)}
          note="Below the warning level"
          tone={low > 0 ? 'warning' : undefined}
          onClick={() => {
            onOpen('stock');
          }}
        />
        <Cell
          label="Run out"
          value={String(out)}
          note="None left"
          tone={out > 0 ? 'danger' : undefined}
          onClick={() => {
            onOpen('stock');
          }}
        />
        <Cell
          label="Used, last 7 days"
          value={formatINR(usedPaise)}
          note="Cost of stock sold"
          onClick={() => {
            onOpen('report');
          }}
        />
        <Cell label="Wasted, last 7 days" value={formatINR(wastedPaise)} note="At cost" />
        <Cell
          label="Stock orders open"
          value={String(openOrders)}
          note="Waiting to come"
          onClick={() => {
            onOpen('orders');
          }}
        />
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
        <section aria-label="Stock counts" className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">Stock counts in {monthFmt.format(asDate(today))}</h2>
            <span className="num text-sm text-ink-2">
              {counted} counted · {missed} missed
            </span>
          </div>
          <p className="text-sm text-ink-2">
            {counts.data?.includes(today)
              ? `${outletName} counted today.`
              : `${outletName} hasn't counted today. A daily count keeps stock right.`}
          </p>
          <ol aria-label="Days this month" className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: lead }, (_, i) => (
              <li key={`lead-${String(i)}`} aria-hidden />
            ))}
            {calendar.map((d) => (
              <li
                key={d.day}
                aria-label={`${dayFmt.format(asDate(d.day))}: ${
                  d.state === 'counted'
                    ? 'counted'
                    : d.state === 'missed'
                      ? 'not counted'
                      : d.state === 'today'
                        ? 'today, not counted yet'
                        : 'to come'
                }`}
                className={cx(
                  'num flex h-10 items-center justify-center rounded-md text-sm',
                  d.state === 'counted' && 'bg-success-soft font-semibold text-success',
                  d.state === 'missed' && 'border border-danger/40 text-danger',
                  d.state === 'today' && 'border border-dashed border-ink font-semibold',
                  d.state === 'ahead' && 'bg-sunken text-ink-3',
                )}
              >
                {d.date}
              </li>
            ))}
          </ol>
          <Button size="md" className="self-start" onClick={onCount}>
            <Icon icon={ClipboardCheck} size={18} />
            Count stock
          </Button>
        </section>

        <section aria-label="Running out soonest" className="flex flex-col">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <h2 className="font-semibold">Running out soonest</h2>
            <span className="text-sm text-ink-2">At the last {USE_WINDOW} days' use</span>
          </div>
          {soonest.length === 0 ? (
            <p className="py-3 text-sm text-ink-2">
              Nothing used in the last {USE_WINDOW} days. Days left show once bills use stock
              through recipes.
            </p>
          ) : null}
          <ol>
            {soonest.map((r) => (
              <li key={r.materialId} className="border-b border-line py-2.5 last:border-0">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate">
                    {r.name}
                    <span className="text-sm text-ink-2">
                      {' '}
                      · {formatQty(Math.max(0, r.qty), r.unit)} left, about{' '}
                      {formatQty(r.perDay, r.unit)} a day
                    </span>
                  </span>
                  <span
                    className={cx(
                      'num shrink-0 font-medium',
                      r.days <= 1 && 'text-danger',
                      r.days > 1 && r.days <= 3 && 'text-warning',
                    )}
                  >
                    {r.days === 0
                      ? 'None left'
                      : r.days === 1
                        ? '1 day'
                        : r.days > 30
                          ? 'Over 30 days'
                          : `${String(r.days)} days`}
                  </span>
                </div>
                <div aria-hidden className="mt-1.5 h-1 rounded-full bg-sunken">
                  <div
                    className={cx(
                      'h-1 rounded-full',
                      r.days <= 1 ? 'bg-danger' : r.days <= 3 ? 'bg-warning' : 'bg-accent',
                    )}
                    style={{
                      width: `${String((Math.min(r.days, USE_WINDOW) / USE_WINDOW) * 100)}%`,
                    }}
                  />
                </div>
              </li>
            ))}
          </ol>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Ranked
          title="Stock used, last 7 days"
          empty="No stock used by bills in the last 7 days."
          rows={[...weekRows]
            .filter((r) => r.soldCostPaise > 0)
            .sort((a, b) => b.soldCostPaise - a.soldCostPaise)
            .slice(0, 6)
            .map((r) => ({
              key: r.materialId,
              label: r.name,
              detail: formatQty(r.sold, r.unit),
              value: formatINR(r.soldCostPaise),
              weight: r.soldCostPaise,
            }))}
        />
        <Ranked
          title="Wasted, last 7 days"
          empty="Nothing wasted in the last 7 days."
          rows={[...weekRows]
            .filter((r) => r.wasted > 0)
            .sort((a, b) => b.wastedCostPaise - a.wastedCostPaise || b.wasted - a.wasted)
            .slice(0, 6)
            .map((r) => ({
              key: r.materialId,
              label: r.name,
              detail: formatQty(r.wasted, r.unit),
              value: formatINR(r.wastedCostPaise),
              weight: Math.max(1, r.wastedCostPaise),
            }))}
        />
      </div>
    </div>
  );
}

function Cell({
  label,
  value,
  note,
  tone,
  onClick,
}: {
  label: string;
  value: string;
  note: string;
  tone?: 'warning' | 'danger';
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className="text-sm text-ink-2">{label}</span>
      <span
        className={cx(
          'num font-display text-2xl font-semibold',
          tone === 'warning' && 'text-warning',
          tone === 'danger' && 'text-danger',
        )}
      >
        {value}
      </span>
      <span className="text-xs text-ink-3">{note}</span>
    </>
  );
  const box = '-mr-px -mb-px flex flex-col gap-0.5 border-r border-b border-line p-4 text-left';
  return onClick ? (
    <button
      type="button"
      onClick={onClick}
      className={cx(box, 'active:bg-sunken hover:bg-sunken/60')}
    >
      {body}
    </button>
  ) : (
    <div role="group" aria-label={label} className={box}>
      {body}
    </div>
  );
}
