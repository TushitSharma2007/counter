import {
  fetchBillingContext,
  fetchSalesReport,
  listManagedOutlets,
  type SalesReport,
} from '@repo/db';
import { businessDate } from '@repo/pos-core';
import {
  formatINR,
  Icon,
  Input,
  Segmented,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { usePrint } from '../billing/print.ts';
import { rupees } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { presetRange, RANGES, type RangeKey } from '../lib/range.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { ReportTable, type Column } from '../reports/ReportTable.tsx';

// Reports (CLAUDE.md §5 item 9): sales by day, item, category, outlet, staff and hour, GST,
// discounts and voids, for any range. PC first; every table downloads as CSV and prints.
export const Route = createFileRoute('/reports')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: ReportsPage,
});

const money = (paise: number) => formatINR(paise, { decimals: 'always' });
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const day = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const time = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const hourLabel = (h: number) => {
  const t = (x: number) => `${String(x % 12 === 0 ? 12 : x % 12)} ${x < 12 ? 'am' : 'pm'}`;
  return `${t(h)} – ${t((h + 1) % 24)}`;
};
const sum = <T,>(rows: T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0);

function ReportsPage() {
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const first = outlets.data?.[0];
  const context = useQuery({
    queryKey: ['billing-context', first?.id],
    enabled: Boolean(first),
    queryFn: () => fetchBillingContext(db, first?.id ?? ''),
  });
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour ?? 4);
  const [rangeKey, setRangeKey] = useState<RangeKey>('week');
  const [custom, setCustom] = useState(() => presetRange('week', today));
  const [outletId, setOutletId] = useState('');
  const range = rangeKey === 'custom' ? custom : presetRange(rangeKey, today);

  const report = useQuery({
    queryKey: ['sales-report', first?.orgId, range.from, range.to, outletId],
    enabled: Boolean(first?.orgId) && range.from <= range.to,
    queryFn: () =>
      fetchSalesReport(db, {
        orgId: first?.orgId ?? '',
        from: range.from,
        to: range.to,
        ...(outletId ? { outletId } : {}),
      }),
  });

  const { print, portal } = usePrint();
  const outletName = outletId
    ? (outlets.data?.find((o) => o.id === outletId)?.name ?? '')
    : 'All outlets';
  const heading = `${outletName} · ${range.from === range.to ? day(range.from) : `${day(range.from)} – ${day(range.to)}`}`;
  const printTable = (title: string) => (node: ReactNode) => {
    print(
      <div className="flex flex-col gap-3 text-sm">
        <p className="font-display text-xl font-semibold">
          {context.data?.org.name} · {title}
        </p>
        <p className="text-ink-2">{heading}</p>
        {node}
      </div>,
      'a4',
    );
  };
  const file = (name: string) => `${name}-${range.from}-to-${range.to}.csv`;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        <span className="ml-2 font-display text-lg font-semibold">Reports</span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5">
        <div className="flex flex-col gap-3">
          <div className="grid gap-3 md:grid-cols-[16rem_1fr]">
            <Select
              label="Outlet"
              hideLabel
              value={outletId}
              options={[
                { value: '', label: 'All outlets' },
                ...(outlets.data ?? []).map((o) => ({ value: o.id, label: o.name })),
              ]}
              onChange={(e) => {
                setOutletId(e.target.value);
              }}
            />
            <div className="overflow-x-auto">
              <Segmented
                label="Dates"
                value={rangeKey}
                options={RANGES}
                onChange={(key) => {
                  if (key === 'custom') setCustom(range);
                  setRangeKey(key);
                }}
                className="min-w-[36rem]"
              />
            </div>
          </div>
          {rangeKey === 'custom' ? (
            <div className="grid max-w-md grid-cols-2 gap-3">
              <Input
                label="From"
                type="date"
                value={custom.from}
                max={today}
                onChange={(e) => {
                  if (e.target.value) setCustom({ ...custom, from: e.target.value });
                }}
              />
              <Input
                label="To"
                type="date"
                value={custom.to}
                max={today}
                {...(custom.from > custom.to ? { error: 'Ends before it starts' } : {})}
                onChange={(e) => {
                  if (e.target.value) setCustom({ ...custom, to: e.target.value });
                }}
              />
            </div>
          ) : null}
          <p className="text-ink-2">{heading}</p>
        </div>

        {report.isPending && range.from <= range.to ? (
          <p className="text-ink-2">Adding it up…</p>
        ) : null}
        {report.isError ? (
          <p className="text-danger">Couldn&rsquo;t load the report. Check your connection.</p>
        ) : null}
        {report.data ? (
          <Report r={report.data} file={file} printTable={printTable} multiOutlet={!outletId} />
        ) : null}
      </main>
      {portal}
    </div>
  );
}

function Report({
  r,
  file,
  printTable,
  multiOutlet,
}: {
  r: SalesReport;
  file: (name: string) => string;
  printTable: (title: string) => (node: ReactNode) => void;
  multiOutlet: boolean;
}) {
  const s = r.summary;
  const tax = s.cgstPaise + s.sgstPaise;
  const figures: [string, string][] = [
    ['Sales', formatINR(s.salesPaise)],
    ['Bills', String(s.bills)],
    ['Average bill', s.bills > 0 ? formatINR(Math.round(s.salesPaise / s.bills / 100) * 100) : '—'],
    ['Discounts', formatINR(s.discountPaise)],
    ['GST collected', formatINR(tax)],
    ['Voids', s.voids > 0 ? `${String(s.voids)} · ${formatINR(s.voidPaise)}` : '0'],
  ];

  const tabs: { key: string; label: string; node: ReactNode }[] = [
    {
      key: 'days',
      label: 'By day',
      node: (
        <ReportTable
          title="Sales by day"
          filename={file('sales-by-day')}
          empty="No bills in these dates."
          onPrint={printTable('Sales by day')}
          rows={r.days}
          columns={
            [
              { label: 'Day', show: (d) => day(d.day), csv: (d) => d.day },
              { label: 'Bills', numeric: true, show: (d) => d.bills, csv: (d) => d.bills },
              {
                label: 'Cash',
                numeric: true,
                show: (d) => money(d.cashPaise),
                csv: (d) => rupees(d.cashPaise),
              },
              {
                label: 'UPI',
                numeric: true,
                show: (d) => money(d.upiPaise),
                csv: (d) => rupees(d.upiPaise),
              },
              {
                label: 'Card',
                numeric: true,
                show: (d) => money(d.cardPaise),
                csv: (d) => rupees(d.cardPaise),
              },
              {
                label: 'Discounts',
                numeric: true,
                show: (d) => money(d.discountPaise),
                csv: (d) => rupees(d.discountPaise),
              },
              {
                label: 'GST',
                numeric: true,
                show: (d) => money(d.taxPaise),
                csv: (d) => rupees(d.taxPaise),
              },
              {
                label: 'Sales',
                numeric: true,
                show: (d) => money(d.salesPaise),
                csv: (d) => rupees(d.salesPaise),
              },
            ] satisfies Column<SalesReport['days'][number]>[]
          }
          total={[
            'Total',
            sum(r.days, (d) => d.bills),
            money(r.payments.cash),
            money(r.payments.upi),
            money(r.payments.card),
            money(s.discountPaise),
            money(tax),
            money(s.salesPaise),
          ]}
        />
      ),
    },
    {
      key: 'items',
      label: 'Items',
      node: (
        <ReportTable
          title="Sales by item"
          filename={file('sales-by-item')}
          empty="Nothing sold in these dates."
          onPrint={printTable('Sales by item')}
          rows={r.items}
          columns={
            [
              { label: 'Item', show: (i) => i.name, csv: (i) => i.name },
              { label: 'Category', show: (i) => i.category, csv: (i) => i.category },
              { label: 'Qty', numeric: true, show: (i) => i.qty, csv: (i) => i.qty },
              {
                label: 'At menu price',
                numeric: true,
                show: (i) => money(i.grossPaise),
                csv: (i) => rupees(i.grossPaise),
              },
              {
                label: 'Discounts',
                numeric: true,
                show: (i) => money(i.discountPaise),
                csv: (i) => rupees(i.discountPaise),
              },
              {
                label: 'Net sales',
                numeric: true,
                show: (i) => money(i.netPaise),
                csv: (i) => rupees(i.netPaise),
              },
            ] satisfies Column<SalesReport['items'][number]>[]
          }
        />
      ),
    },
    {
      key: 'categories',
      label: 'Categories',
      node: (
        <ReportTable
          title="Sales by category"
          filename={file('sales-by-category')}
          empty="Nothing sold in these dates."
          onPrint={printTable('Sales by category')}
          rows={r.categories}
          columns={
            [
              { label: 'Category', show: (c) => c.name, csv: (c) => c.name },
              { label: 'Qty', numeric: true, show: (c) => c.qty, csv: (c) => c.qty },
              {
                label: 'At menu price',
                numeric: true,
                show: (c) => money(c.grossPaise),
                csv: (c) => rupees(c.grossPaise),
              },
              {
                label: 'Net sales',
                numeric: true,
                show: (c) => money(c.netPaise),
                csv: (c) => rupees(c.netPaise),
              },
            ] satisfies Column<SalesReport['categories'][number]>[]
          }
        />
      ),
    },
    ...(multiOutlet
      ? [
          {
            key: 'outlets',
            label: 'Outlets',
            node: (
              <ReportTable
                title="Sales by outlet"
                filename={file('sales-by-outlet')}
                empty="No outlets."
                onPrint={printTable('Sales by outlet')}
                rows={r.outlets}
                columns={
                  [
                    { label: 'Outlet', show: (o) => `${o.name} (${o.code})`, csv: (o) => o.name },
                    { label: 'Bills', numeric: true, show: (o) => o.bills, csv: (o) => o.bills },
                    {
                      label: 'Discounts',
                      numeric: true,
                      show: (o) => money(o.discountPaise),
                      csv: (o) => rupees(o.discountPaise),
                    },
                    {
                      label: 'GST',
                      numeric: true,
                      show: (o) => money(o.taxPaise),
                      csv: (o) => rupees(o.taxPaise),
                    },
                    {
                      label: 'Sales',
                      numeric: true,
                      show: (o) => money(o.salesPaise),
                      csv: (o) => rupees(o.salesPaise),
                    },
                  ] satisfies Column<SalesReport['outlets'][number]>[]
                }
              />
            ),
          },
        ]
      : []),
    {
      key: 'staff',
      label: 'Staff',
      node: (
        <ReportTable
          title="Sales by staff"
          filename={file('sales-by-staff')}
          empty="No bills in these dates."
          onPrint={printTable('Sales by staff')}
          rows={r.staff}
          columns={
            [
              { label: 'Billed by', show: (p) => p.name, csv: (p) => p.name },
              { label: 'Bills', numeric: true, show: (p) => p.bills, csv: (p) => p.bills },
              {
                label: 'Discounts given',
                numeric: true,
                show: (p) => money(p.discountPaise),
                csv: (p) => rupees(p.discountPaise),
              },
              { label: 'Voids', numeric: true, show: (p) => p.voids, csv: (p) => p.voids },
              {
                label: 'Sales',
                numeric: true,
                show: (p) => money(p.salesPaise),
                csv: (p) => rupees(p.salesPaise),
              },
            ] satisfies Column<SalesReport['staff'][number]>[]
          }
        />
      ),
    },
    {
      key: 'hours',
      label: 'Hours',
      node: (
        <ReportTable
          title="Sales by hour"
          filename={file('sales-by-hour')}
          empty="No bills in these dates."
          onPrint={printTable('Sales by hour')}
          rows={r.hours}
          columns={
            [
              { label: 'Hour', show: (h) => hourLabel(h.hour), csv: (h) => hourLabel(h.hour) },
              { label: 'Bills', numeric: true, show: (h) => h.bills, csv: (h) => h.bills },
              {
                label: 'Sales',
                numeric: true,
                show: (h) => money(h.salesPaise),
                csv: (h) => rupees(h.salesPaise),
              },
            ] satisfies Column<SalesReport['hours'][number]>[]
          }
        />
      ),
    },
    {
      key: 'gst',
      label: 'GST',
      node: (
        <div className="flex flex-col gap-3">
          <ReportTable
            title="GST by rate"
            filename={file('gst-by-rate')}
            empty="No GST in these dates (or the business is on the composition scheme)."
            onPrint={printTable('GST by rate')}
            rows={r.gst}
            columns={
              [
                {
                  label: 'Rate',
                  show: (g) => `${String(g.rateBp / 100)}%`,
                  csv: (g) => g.rateBp / 100,
                },
                {
                  label: 'Taxable value',
                  numeric: true,
                  show: (g) => money(g.taxablePaise),
                  csv: (g) => rupees(g.taxablePaise),
                },
                {
                  label: 'CGST',
                  numeric: true,
                  show: (g) => money(g.cgstPaise),
                  csv: (g) => rupees(g.cgstPaise),
                },
                {
                  label: 'SGST',
                  numeric: true,
                  show: (g) => money(g.sgstPaise),
                  csv: (g) => rupees(g.sgstPaise),
                },
                {
                  label: 'Total tax',
                  numeric: true,
                  show: (g) => money(g.cgstPaise + g.sgstPaise),
                  csv: (g) => rupees(g.cgstPaise + g.sgstPaise),
                },
              ] satisfies Column<SalesReport['gst'][number]>[]
            }
          />
          <p className="text-sm text-ink-2">
            As billed: taxable value {money(s.taxablePaise)}, CGST {money(s.cgstPaise)}, SGST{' '}
            {money(s.sgstPaise)}. The split by rate is worked out from each item and can differ from
            the billed totals by a few paise of rounding.
          </p>
        </div>
      ),
    },
    {
      key: 'discounts',
      label: 'Discounts',
      node: (
        <ReportTable
          title="Discounted bills"
          filename={file('discounts')}
          empty="No discounts in these dates."
          onPrint={printTable('Discounted bills')}
          rows={r.discounts}
          columns={
            [
              {
                label: 'Bill',
                show: (d) => <span className="num">{d.billNumber}</span>,
                csv: (d) => d.billNumber,
              },
              { label: 'When', show: (d) => time.format(new Date(d.at)), csv: (d) => d.at },
              { label: 'Billed by', show: (d) => d.billedBy, csv: (d) => d.billedBy },
              { label: 'Reason', show: (d) => d.reason ?? 'Item discount', csv: (d) => d.reason },
              { label: 'Approved by', show: (d) => d.approvedBy ?? '—', csv: (d) => d.approvedBy },
              {
                label: 'Bill',
                numeric: true,
                show: (d) => money(d.itemTotalPaise),
                csv: (d) => rupees(d.itemTotalPaise),
              },
              {
                label: 'Discount',
                numeric: true,
                show: (d) => money(d.discountPaise),
                csv: (d) => rupees(d.discountPaise),
              },
            ] satisfies Column<SalesReport['discounts'][number]>[]
          }
        />
      ),
    },
    {
      key: 'voids',
      label: 'Voids',
      node: (
        <ReportTable
          title="Voided bills"
          filename={file('voids')}
          empty="No voids in these dates."
          onPrint={printTable('Voided bills')}
          rows={r.voids}
          columns={
            [
              {
                label: 'Bill',
                show: (v) => <span className="num">{v.billNumber}</span>,
                csv: (v) => v.billNumber,
              },
              { label: 'Voided', show: (v) => time.format(new Date(v.at)), csv: (v) => v.at },
              { label: 'Billed by', show: (v) => v.billedBy, csv: (v) => v.billedBy },
              { label: 'Reason', show: (v) => v.reason, csv: (v) => v.reason },
              { label: 'Approved by', show: (v) => v.approvedBy ?? '—', csv: (v) => v.approvedBy },
              {
                label: 'Amount',
                numeric: true,
                show: (v) => money(v.totalPaise),
                csv: (v) => rupees(v.totalPaise),
              },
            ] satisfies Column<SalesReport['voids'][number]>[]
          }
        />
      ),
    },
  ];

  return (
    <>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border-y border-line py-4 sm:grid-cols-3 lg:grid-cols-6">
        {figures.map(([label, value]) => (
          <div key={label}>
            <dt className="text-sm text-ink-2">{label}</dt>
            <dd className="num font-display text-xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      <Tabs defaultValue="days" className="flex flex-col gap-4">
        <div className="overflow-x-auto">
          <TabsList>
            {tabs.map((t) => (
              <TabsTrigger key={t.key} value={t.key}>
                {t.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {tabs.map((t) => (
          <TabsContent key={t.key} value={t.key}>
            {t.node}
          </TabsContent>
        ))}
      </Tabs>
    </>
  );
}
