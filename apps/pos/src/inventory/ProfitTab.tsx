import { fetchItemProfit, type ItemProfit } from '@repo/db';
import { margin, percent } from '@repo/pos-core';
import {
  Button,
  cx,
  formatINR,
  Segmented,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { downloadCsv } from '../lib/csv.ts';
import { db } from '../lib/db.ts';

type Period = 'today' | 'week' | 'month';
const DAYS: Record<Period, number> = { today: 1, week: 7, month: 30 };

function daysBefore(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - n);
  return d.toISOString().slice(0, 10);
}

const rupees = (p: number) => (p / 100).toFixed(2);

/** Profit by item over recent days: what sold, what it brought in without GST, what it cost. */
export function ProfitTab({
  orgId,
  outletId,
  outletName,
  today,
  canSeeAll,
}: {
  orgId: string;
  outletId: string;
  outletName: string;
  today: string;
  /** Owners with more than one outlet can add them all up. */
  canSeeAll: boolean;
}) {
  const [period, setPeriod] = useState<Period>('week');
  const [all, setAll] = useState(false);
  const from = daysBefore(today, DAYS[period] - 1);
  const scope = all && canSeeAll ? undefined : outletId;
  const profit = useQuery({
    queryKey: ['item-profit', orgId, scope ?? 'all', from, today],
    enabled: orgId !== '' && outletId !== '',
    queryFn: () =>
      fetchItemProfit(db, { orgId, from, to: today, ...(scope ? { outletId: scope } : {}) }),
  });
  const rows: (ItemProfit & { profitPaise: number; foodCost: number | null; tooHigh: boolean })[] =
    (profit.data ?? [])
      .map((r) => ({ ...r, ...margin(r.revenuePaise, r.costPaise) }))
      .sort((a, b) => b.profitPaise - a.profitPaise);
  const total = rows.reduce(
    (t, r) => ({
      qty: t.qty + r.qty,
      revenue: t.revenue + r.revenuePaise,
      cost: t.cost + r.costPaise,
      uncosted: t.uncosted + r.uncostedQty,
    }),
    { qty: 0, revenue: 0, cost: 0, uncosted: 0 },
  );
  const overall = margin(total.revenue, total.cost);
  const name = (r: ItemProfit) => (r.variantName ? `${r.name} (${r.variantName})` : r.name);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Days"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'week', label: '7 days' },
            { value: 'month', label: '30 days' },
          ]}
          className="w-72"
        />
        {canSeeAll ? (
          <Segmented
            label="Outlets"
            value={all ? 'all' : 'one'}
            onChange={(v) => {
              setAll(v === 'all');
            }}
            options={[
              { value: 'one', label: outletName || 'This outlet' },
              { value: 'all', label: 'All outlets' },
            ]}
            className="w-72"
          />
        ) : null}
        <Button
          size="sm"
          variant="secondary"
          className="ml-auto"
          disabled={rows.length === 0}
          onClick={() => {
            downloadCsv(
              `profit-by-item-${from}-to-${today}.csv`,
              [
                'Item',
                'Sold',
                'Sales without GST',
                'Cost',
                'Profit',
                'Food cost %',
                'Sold with no recipe',
              ],
              rows.map((r) => [
                name(r),
                r.qty,
                rupees(r.revenuePaise),
                rupees(r.costPaise),
                rupees(r.profitPaise),
                r.foodCost === null ? '' : Math.round(r.foodCost * 100),
                r.uncostedQty,
              ]),
            );
          }}
        >
          CSV
        </Button>
      </div>

      {profit.isPending ? <p className="text-ink-2">Loading…</p> : null}
      {profit.isSuccess && rows.length === 0 ? (
        <p className="py-6 text-ink-2">
          No sales in these days. Pick more days, or bill something first.
        </p>
      ) : null}
      {rows.length > 0 ? (
        <>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-y border-line py-4 sm:grid-cols-4">
            <div>
              <dt className="text-sm text-ink-2">Sales without GST</dt>
              <dd className="num font-display text-xl font-semibold">{formatINR(total.revenue)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-2">Cost of what sold</dt>
              <dd className="num font-display text-xl font-semibold">{formatINR(total.cost)}</dd>
            </div>
            <div>
              <dt className="text-sm text-ink-2">Gross profit</dt>
              <dd
                className={cx(
                  'num font-display text-xl font-semibold',
                  overall.profitPaise < 0 && 'text-danger',
                )}
              >
                {formatINR(overall.profitPaise)}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-ink-2">Food cost</dt>
              <dd
                className={cx(
                  'num font-display text-xl font-semibold',
                  overall.tooHigh && 'text-danger',
                )}
              >
                {overall.foodCost === null ? '–' : percent(overall.foodCost)}
              </dd>
            </div>
          </dl>
          {total.uncosted > 0 ? (
            <p className="text-sm text-ink-2">
              {total.uncosted} sold with no recipe, so their cost isn&rsquo;t counted. Add recipes
              in Recipes to make this complete.
            </p>
          ) : null}
          <Table aria-label="Profit by item">
            <THead>
              <Tr>
                <Th>Item</Th>
                <Th numeric>Sold</Th>
                <Th numeric>Sales without GST</Th>
                <Th numeric>Cost</Th>
                <Th numeric>Profit</Th>
                <Th numeric>Food cost</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={`${r.itemId ?? r.name}-${r.variantName ?? ''}`}>
                  <Td className="font-medium">
                    {name(r)}
                    {r.uncostedQty > 0 ? (
                      <span className="block text-sm font-normal text-ink-2">
                        {r.uncostedQty === r.qty
                          ? 'No recipe'
                          : `${String(r.uncostedQty)} with no recipe`}
                      </span>
                    ) : null}
                  </Td>
                  <Td numeric>{r.qty}</Td>
                  <Td numeric>{formatINR(r.revenuePaise)}</Td>
                  <Td numeric>{r.uncostedQty === r.qty ? '–' : formatINR(r.costPaise)}</Td>
                  <Td numeric className={cx(r.profitPaise < 0 && 'text-danger')}>
                    {formatINR(r.profitPaise)}
                  </Td>
                  <Td numeric>
                    {r.uncostedQty === r.qty || r.foodCost === null ? (
                      '–'
                    ) : (
                      <span
                        className={cx('inline-flex items-center gap-2', r.tooHigh && 'text-danger')}
                      >
                        {r.tooHigh ? (
                          <StatusPill tone="danger" className="!h-6">
                            High
                          </StatusPill>
                        ) : null}
                        {percent(r.foodCost)}
                      </span>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
          <p className="text-sm text-ink-2">
            Sales are after discounts, without GST. Cost is what the stock each sale used cost at
            the time. Voided bills aren&rsquo;t counted.
          </p>
        </>
      ) : null}
    </div>
  );
}
