import { fetchStockReport, type StockReportRow } from '@repo/db';
import { Button, cx, formatINR, Segmented, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { downloadCsv } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { presetRange } from '../lib/range.ts';
import { bigUnit, formatQty, toBig } from '../lib/units.ts';

type Period = 'today' | 'yesterday' | 'week' | 'month';

type QtyKey =
  | 'purchased'
  | 'made'
  | 'received'
  | 'sold'
  | 'usedInBatches'
  | 'wasted'
  | 'sent'
  | 'countDifference';

/** The ins and outs between opening and closing; a column shows only when something moved. */
const MOVES: { key: QtyKey; label: string; always?: boolean }[] = [
  { key: 'purchased', label: 'Bought' },
  { key: 'made', label: 'Made' },
  { key: 'received', label: 'Received' },
  { key: 'sold', label: 'Sold', always: true },
  { key: 'usedInBatches', label: 'In batches' },
  { key: 'wasted', label: 'Wasted' },
  { key: 'sent', label: 'Sent' },
  { key: 'countDifference', label: 'Count +/−' },
];

const rupees = (p: number) => (p / 100).toFixed(2);
const signed = (qty: number, unit: StockReportRow['unit']) =>
  `${qty > 0 ? '+' : ''}${formatQty(qty, unit)}`;

/** Opening and closing stock per material, with everything in between, valued at cost. */
export function StockReportTab({
  outletId,
  outletName,
  today,
}: {
  outletId: string;
  outletName: string;
  today: string;
}) {
  const [period, setPeriod] = useState<Period>('today');
  const { from, to } = presetRange(period, today);
  const report = useQuery({
    queryKey: ['stock-report', outletId, from, to],
    enabled: outletId !== '',
    queryFn: () => fetchStockReport(db, { outletId, from, to }),
  });
  const all = report.data ?? [];
  // Materials with no stock and nothing happening say nothing.
  const rows = all.filter(
    (r) => r.opening !== 0 || r.closing !== 0 || MOVES.some((m) => r[m.key] !== 0),
  );
  const columns = MOVES.filter((m) => m.always === true || rows.some((r) => r[m.key] !== 0));
  const sum = (pick: (r: StockReportRow) => number) => rows.reduce((t, r) => t + pick(r), 0);
  const totals = {
    opening: sum((r) => r.openingValuePaise),
    sold: sum((r) => r.soldCostPaise),
    wasted: sum((r) => r.wastedCostPaise),
    count: sum((r) => r.countCostPaise),
    closing: sum((r) => r.closingValuePaise),
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Days"
          value={period}
          onChange={setPeriod}
          options={[
            { value: 'today', label: 'Today' },
            { value: 'yesterday', label: 'Yesterday' },
            { value: 'week', label: '7 days' },
            { value: 'month', label: 'This month' },
          ]}
          className="w-[26rem] max-w-full"
        />
        <Button
          size="sm"
          variant="secondary"
          className="ml-auto"
          disabled={rows.length === 0}
          onClick={() => {
            downloadCsv(
              `stock-${outletName.toLowerCase().replace(/\W+/g, '-')}-${from}-to-${to}.csv`,
              [
                'Material',
                'Unit',
                'Opening',
                ...MOVES.map((m) => m.label.replace('+/−', 'difference')),
                'Closing',
                'Cost of sold (₹)',
                'Cost of wasted (₹)',
                'Count difference (₹)',
                'Closing value (₹)',
              ],
              rows.map((r) => [
                r.name,
                bigUnit(r.unit),
                toBig(r.opening, r.unit),
                ...MOVES.map((m) => toBig(r[m.key], r.unit)),
                toBig(r.closing, r.unit),
                rupees(r.soldCostPaise),
                rupees(r.wastedCostPaise),
                rupees(r.countCostPaise),
                rupees(r.closingValuePaise),
              ]),
            );
          }}
        >
          CSV
        </Button>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 border-b border-line pb-4 md:grid-cols-5">
        {[
          { label: 'Opening stock', value: totals.opening },
          { label: 'Used by sales', value: totals.sold },
          { label: 'Wasted', value: totals.wasted },
          { label: 'Count difference', value: totals.count, signed: true },
          { label: 'Closing stock', value: totals.closing },
        ].map((t) => (
          <div key={t.label}>
            <dt className="text-sm text-ink-2">{t.label}</dt>
            <dd
              className={cx(
                'num font-display text-xl font-semibold',
                t.signed === true && t.value < 0 && 'text-danger',
              )}
            >
              {t.signed === true && t.value > 0 ? '+' : ''}
              {formatINR(t.value)}
            </dd>
          </div>
        ))}
      </dl>

      {report.isPending ? (
        <p className="py-6 text-ink-2">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="py-6 text-ink-2">
          No stock or changes at {outletName} in these days. Record a purchase or an opening count
          to start.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <Table aria-label="Opening and closing stock">
            <THead>
              <Tr>
                <Th>Material</Th>
                <Th numeric>Opening</Th>
                {columns.map((c) => (
                  <Th key={c.key} numeric>
                    {c.label}
                  </Th>
                ))}
                <Th numeric>Closing</Th>
                <Th numeric>Value</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.materialId}>
                  <Td>
                    <span className="font-medium">{r.name}</span>
                    {r.madeHere ? (
                      <span className="block text-sm text-ink-2">Made here</span>
                    ) : null}
                  </Td>
                  <Td numeric className="text-ink-2">
                    {formatQty(r.opening, r.unit)}
                  </Td>
                  {columns.map((c) => (
                    <Td
                      key={c.key}
                      numeric
                      className={cx(
                        r[c.key] === 0 && 'text-ink-3',
                        c.key === 'countDifference' && r[c.key] < 0 && 'text-danger',
                      )}
                    >
                      {r[c.key] === 0
                        ? '—'
                        : c.key === 'countDifference'
                          ? signed(r[c.key], r.unit)
                          : formatQty(r[c.key], r.unit)}
                    </Td>
                  ))}
                  <Td numeric className={cx('font-medium', r.closing < 0 && 'text-danger')}>
                    {formatQty(r.closing, r.unit)}
                  </Td>
                  <Td numeric>{formatINR(Math.max(0, r.closingValuePaise))}</Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </div>
      )}
      <p className="text-sm text-ink-2">
        Sales, wastage and count differences are valued at what the stock cost when it moved;
        opening and closing stock at today’s cost. A count shows here as the difference it found.
      </p>
    </div>
  );
}
