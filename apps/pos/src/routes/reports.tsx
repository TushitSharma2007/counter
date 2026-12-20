import {
  fetchBillingContext,
  fetchReportExtras,
  fetchSalesReport,
  isSignedIn,
  listManagedOutlets,
  type ReportExtras,
  type SalesReport,
} from '@repo/db';
import { businessDate } from '@repo/pos-core';
import { Button, formatINR, Icon, Input, Segmented, Select } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect, useNavigate } from '@tanstack/react-router';
import { ArrowLeft, ChevronRight, FileSpreadsheet, Printer } from 'lucide-react';
import { z } from 'zod';
import { useState, type ReactNode } from 'react';
import { usePrint } from '../billing/print.ts';
import { typeLabel } from '../kitchen/labels.ts';
import { rupees } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { presetRange, RANGES, type RangeKey } from '../lib/range.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { downloadXlsx } from '../lib/xlsx.ts';
import { executiveReport, executiveSheet } from '../reports/executive.ts';
import { ExecutiveSummary } from '../reports/ExecutiveSummary.tsx';
import { ReportTable } from '../reports/ReportTable.tsx';
import { ALL_REPORTS, REPORT_KEYS, reportTitle, type ReportKey } from '../reports/catalog.ts';
import { ReportsHub } from '../reports/Hub.tsx';
import { tableSheet, type Column, type TableSpec } from '../reports/sheet.ts';

// Reports (CLAUDE.md §5 item 9, docs/PARITY_PLAN.md §6): a one-page summary, then sales by day,
// item, size, category, outlet, counter, order type, staff and hour, GST, discounts, voids and
// items taken off kitchen tickets, for any range. PC first; every table prints and downloads as
// CSV or Excel, and the whole report downloads as one workbook.
export const Route = createFileRoute('/reports')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    if (!(await isSignedIn(db))) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  validateSearch: z.object({ r: z.enum(REPORT_KEYS).optional().catch(undefined) }),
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
/** Column makers for one table's rows: amounts, counts and text. */
function columnsFor<T>() {
  return {
    amount: (label: string, pick: (r: T) => number): Column<T> => ({
      label,
      numeric: true,
      show: (r) => money(pick(r)),
      csv: (r) => rupees(pick(r)),
    }),
    count: (label: string, pick: (r: T) => number): Column<T> => ({
      label,
      numeric: true,
      show: pick,
      csv: pick,
    }),
    text: (label: string, pick: (r: T) => string | null): Column<T> => ({
      label,
      show: (r) => pick(r) ?? '—',
      csv: pick,
    }),
  };
}
type Columns<T> = ReturnType<typeof columnsFor<T>>;

function ReportsPage() {
  const { r: reportKey } = Route.useSearch();
  const navigate = useNavigate();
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
  const args = {
    orgId: first?.orgId ?? '',
    from: range.from,
    to: range.to,
    ...(outletId ? { outletId } : {}),
  };
  const ready = Boolean(first?.orgId) && range.from <= range.to && reportKey !== undefined;

  const report = useQuery({
    queryKey: ['sales-report', first?.orgId, range.from, range.to, outletId],
    enabled: ready,
    queryFn: () => fetchSalesReport(db, args),
  });
  const extras = useQuery({
    queryKey: ['report-extras', first?.orgId, range.from, range.to, outletId],
    enabled: ready,
    queryFn: () => fetchReportExtras(db, args),
  });

  const { print, portal } = usePrint();
  const outletName = outletId
    ? (outlets.data?.find((o) => o.id === outletId)?.name ?? '')
    : 'All outlets';
  const dates = range.from === range.to ? day(range.from) : `${day(range.from)} – ${day(range.to)}`;
  const heading = [context.data?.org.name ?? '', `${outletName} · ${dates}`];
  const printPage = (title: string) => (node: ReactNode) => {
    print(
      <div className="flex flex-col gap-3 text-sm">
        <p className="font-display text-xl font-semibold">
          {heading[0]} · {title}
        </p>
        <p className="text-ink-2">{heading[1]}</p>
        {node}
      </div>,
      'a4',
    );
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          className="flex h-11 lg:hidden items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          My outlets
        </Link>
        {reportKey ? (
          <nav aria-label="Breadcrumb" className="ml-2 flex min-w-0 items-center gap-1">
            <Link
              to="/reports"
              className="flex h-11 items-center rounded-md px-1 font-display text-lg font-semibold text-canvas/70 active:bg-canvas/10"
            >
              Reports
            </Link>
            <Icon icon={ChevronRight} size={16} className="shrink-0 text-canvas/50" />
            <span className="truncate font-display text-lg font-semibold">
              {reportTitle(reportKey)}
            </span>
          </nav>
        ) : (
          <span className="ml-2 font-display text-lg font-semibold">Reports</span>
        )}
      </header>

      {!reportKey ? (
        <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5">
          <ReportsHub />
        </main>
      ) : (
        <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-5">
          <div className="flex flex-col gap-3">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-[16rem_16rem_1fr]">
              <Select
                label="Report"
                hideLabel
                value={reportKey}
                options={ALL_REPORTS.filter((x) => x.key).map((x) => ({
                  value: x.key ?? '',
                  label: x.title,
                }))}
                onChange={(e) => {
                  void navigate({ to: '/reports', search: { r: e.target.value as ReportKey } });
                }}
              />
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
              <div className="overflow-x-auto md:col-span-2 xl:col-span-1">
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
            <p className="text-ink-2">{heading[1]}</p>
          </div>

          {report.isPending && ready ? <p className="text-ink-2">Adding it up…</p> : null}
          {report.isError || extras.isError ? (
            <p className="text-danger">Couldn&rsquo;t load the report. Check your connection.</p>
          ) : null}
          {report.data ? (
            <Report
              r={report.data}
              x={extras.data}
              heading={heading}
              range={`${range.from}-to-${range.to}`}
              printPage={printPage}
              multiOutlet={!outletId}
              only={reportKey}
            />
          ) : null}
        </main>
      )}
      {portal}
    </div>
  );
}

interface Tab {
  key: string;
  label: string;
  node: ReactNode;
  /** The tab's tables as workbook sheets. */
  sheets: ReturnType<typeof tableSheet>[];
}

function Report({
  r,
  x,
  heading,
  range,
  printPage,
  multiOutlet,
  only,
}: {
  only: ReportKey;
  r: SalesReport;
  x: ReportExtras | undefined;
  heading: string[];
  range: string;
  printPage: (title: string) => (node: ReactNode) => void;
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
  const executive = executiveReport(r, x);

  const table = <T,>(
    key: string,
    label: string,
    rows: T[],
    build: (c: Columns<T>) => Omit<TableSpec<T>, 'rows'>,
  ): Tab => {
    const spec: TableSpec<T> = { ...build(columnsFor<T>()), rows };
    return {
      key,
      label,
      node: (
        <ReportTable spec={spec} heading={heading} range={range} onPrint={printPage(spec.title)} />
      ),
      sheets: [tableSheet(spec, heading)],
    };
  };

  const tabs: Tab[] = [
    {
      key: 'summary',
      label: 'Summary',
      node: (
        <section aria-label="Summary" className="flex flex-col gap-4">
          <div className="flex justify-end">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                printPage('Summary')(<ExecutiveSummary sections={executive} />);
              }}
            >
              <Icon icon={Printer} size={16} />
              Print / PDF
            </Button>
          </div>
          <ExecutiveSummary sections={executive} />
          {!x ? <p className="text-sm text-ink-2">Adding up payments and expenses…</p> : null}
        </section>
      ),
      sheets: [executiveSheet(executive, heading)],
    },
    table('days', 'By day', r.days, (c) => ({
      title: 'Sales by day',
      file: 'sales-by-day',
      empty: 'No bills in these dates.',
      columns: [
        { label: 'Day', show: (d) => day(d.day), csv: (d) => d.day },
        c.count('Bills', (d) => d.bills),
        c.amount('Cash', (d) => d.cashPaise),
        c.amount('UPI', (d) => d.upiPaise),
        c.amount('Card', (d) => d.cardPaise),
        ...(r.payments.online > 0
          ? [c.amount('Zomato, Swiggy', (d: (typeof r.days)[number]) => d.onlinePaise)]
          : []),
        c.amount('Discounts', (d) => d.discountPaise),
        c.amount('GST', (d) => d.taxPaise),
        c.amount('Sales', (d) => d.salesPaise),
      ],
      total: {
        show: [
          'Total',
          sum(r.days, (d) => d.bills),
          money(r.payments.cash),
          money(r.payments.upi),
          money(r.payments.card),
          ...(r.payments.online > 0 ? [money(r.payments.online)] : []),
          money(s.discountPaise),
          money(tax),
          money(s.salesPaise),
        ],
        cells: [
          'Total',
          sum(r.days, (d) => d.bills),
          rupees(r.payments.cash),
          rupees(r.payments.upi),
          rupees(r.payments.card),
          ...(r.payments.online > 0 ? [rupees(r.payments.online)] : []),
          rupees(s.discountPaise),
          rupees(tax),
          rupees(s.salesPaise),
        ],
      },
    })),
    table('items', 'Items', r.items, (c) => ({
      title: 'Sales by item',
      file: 'sales-by-item',
      empty: 'Nothing sold in these dates.',
      columns: [
        c.text('Item', (i) => i.name),
        c.text('Category', (i) => i.category),
        c.count('Qty', (i) => i.qty),
        c.amount('At menu price', (i) => i.grossPaise),
        c.amount('Discounts', (i) => i.discountPaise),
        c.amount('Net sales', (i) => i.netPaise),
      ],
    })),
    table('sizes', 'Sizes', x?.variants ?? [], (c) => ({
      title: 'Sizes sold',
      file: 'sizes-sold',
      empty: 'No items with sizes sold in these dates.',
      columns: [
        c.text('Item', (v) => v.item),
        c.text('Size', (v) => v.variant),
        c.count('Qty', (v) => v.qty),
        c.amount('Net sales', (v) => v.netPaise),
      ],
    })),
    table('categories', 'Categories', r.categories, (c) => ({
      title: 'Sales by category',
      file: 'sales-by-category',
      empty: 'Nothing sold in these dates.',
      columns: [
        c.text('Category', (g) => g.name),
        c.count('Qty', (g) => g.qty),
        c.amount('At menu price', (g) => g.grossPaise),
        c.amount('Net sales', (g) => g.netPaise),
      ],
    })),
    ...(multiOutlet
      ? [
          table('outlets', 'Outlets', r.outlets, (c) => ({
            title: 'Sales by outlet',
            file: 'sales-by-outlet',
            empty: 'No outlets.',
            columns: [
              {
                label: 'Outlet',
                show: (o) => `${o.name} (${o.code})`,
                csv: (o) => o.name,
              },
              c.count('Bills', (o) => o.bills),
              c.amount('Discounts', (o) => o.discountPaise),
              c.amount('GST', (o) => o.taxPaise),
              c.amount('Sales', (o) => o.salesPaise),
            ],
          })),
        ]
      : []),
    table('counters', 'Counters', x?.counters ?? [], (c) => ({
      title: 'Sales by counter',
      file: 'sales-by-counter',
      empty: 'No bills in these dates.',
      columns: [
        c.text('Outlet', (k) => k.outlet),
        c.text('Counter', (k) => `${k.code} · ${k.personal ? `${k.label} (own phone)` : k.label}`),
        c.count('Bills', (k) => k.bills),
        c.count('Voids', (k) => k.voids),
        c.amount('Sales', (k) => k.salesPaise),
      ],
    })),
    table('types', 'Order types', x?.orderTypes ?? [], (c) => ({
      title: 'Sales by order type',
      file: 'sales-by-order-type',
      empty: 'No bills in these dates.',
      columns: [
        c.text('Order type', (t) => typeLabel(t)),
        c.count('Bills', (t) => t.bills),
        c.amount('Average bill', (t) =>
          t.bills > 0 ? Math.round(t.salesPaise / t.bills / 100) * 100 : 0,
        ),
        c.amount('Sales', (t) => t.salesPaise),
      ],
    })),
    table('staff', 'Staff', r.staff, (c) => ({
      title: 'Sales by staff',
      file: 'sales-by-staff',
      empty: 'No bills in these dates.',
      columns: [
        c.text('Billed by', (p) => p.name),
        c.count('Bills', (p) => p.bills),
        c.amount('Discounts given', (p) => p.discountPaise),
        c.count('Voids', (p) => p.voids),
        c.amount('Sales', (p) => p.salesPaise),
      ],
    })),
    table('hours', 'Hours', r.hours, (c) => ({
      title: 'Sales by hour',
      file: 'sales-by-hour',
      empty: 'No bills in these dates.',
      columns: [
        c.text('Hour', (h) => hourLabel(h.hour)),
        c.count('Bills', (h) => h.bills),
        c.amount('Sales', (h) => h.salesPaise),
      ],
    })),
    {
      ...table('gst', 'GST', r.gst, (c) => ({
        ...(s.platformSalesPaise > 0
          ? {
              note: `Not in this table: ${money(s.platformSalesPaise)} sold through Zomato and Swiggy. They collect and pay the GST on those orders (section 9(5)), but your return still lists the sales, so give this figure to your accountant.`,
            }
          : {}),
        title: 'GST by rate',
        file: 'gst-by-rate',
        empty: 'No GST in these dates (or the business is on the composition scheme).',
        columns: [
          {
            label: 'Rate',
            show: (g) => `${String(g.rateBp / 100)}%`,
            csv: (g) => `${String(g.rateBp / 100)}%`,
          },
          c.amount('Taxable value', (g) => g.taxablePaise),
          c.amount('CGST', (g) => g.cgstPaise),
          c.amount('SGST', (g) => g.sgstPaise),
          c.amount('Total tax', (g) => g.cgstPaise + g.sgstPaise),
        ],
      })),
    },
    table('discounts', 'Discounts', r.discounts, (c) => ({
      title: 'Discounted bills',
      file: 'discounts',
      empty: 'No discounts in these dates.',
      columns: [
        {
          label: 'Bill',
          show: (d) => <span className="num">{d.billNumber}</span>,
          csv: (d) => d.billNumber,
        },
        { label: 'When', show: (d) => time.format(new Date(d.at)), csv: (d) => d.at },
        c.text('Billed by', (d) => d.billedBy),
        { label: 'Reason', show: (d) => d.reason ?? 'Item discount', csv: (d) => d.reason },
        c.text('Approved by', (d) => d.approvedBy),
        c.amount('Bill', (d) => d.itemTotalPaise),
        c.amount('Discount', (d) => d.discountPaise),
      ],
    })),
    table('voids', 'Voids', r.voids, (c) => ({
      title: 'Voided bills',
      file: 'voids',
      empty: 'No voids in these dates.',
      columns: [
        {
          label: 'Bill',
          show: (v) => <span className="num">{v.billNumber}</span>,
          csv: (v) => v.billNumber,
        },
        { label: 'Voided', show: (v) => time.format(new Date(v.at)), csv: (v) => v.at },
        c.text('Billed by', (v) => v.billedBy),
        c.text('Reason', (v) => v.reason),
        c.text('Approved by', (v) => v.approvedBy),
        c.amount('Amount', (v) => v.totalPaise),
      ],
    })),
    table('rewards', 'Rewards', x?.rewards ?? [], (c) => ({
      title: 'Free loyalty rewards given',
      file: 'loyalty-rewards',
      empty: 'No free rewards were given in these dates.',
      columns: [
        { label: 'When', show: (r) => time.format(new Date(r.at)), csv: (r) => r.at },
        c.text('Outlet', (r) => r.outlet),
        {
          label: 'Bill',
          show: (r) => <span className="num">{r.billNumber}</span>,
          csv: (r) => r.billNumber,
        },
        c.text('Customer', (r) => r.customer),
        c.text('Item', (r) => r.item),
        c.count('Qty', (r) => r.qty),
        c.amount('Stock cost', (r) => r.costPaise),
      ],
    })),
    table('kots', 'Taken off KOTs', x?.kotChanges ?? [], (c) => ({
      title: 'Items taken off kitchen tickets',
      file: 'kot-changes',
      empty: 'Nothing was taken off a kitchen ticket in these dates.',
      columns: [
        { label: 'When', show: (k) => time.format(new Date(k.at)), csv: (k) => k.at },
        c.text('Outlet', (k) => k.outlet),
        c.text(
          'KOT',
          (k) => `${k.deviceCode} KOT ${String(k.kot)}${k.cancelled ? ' (cancelled)' : ''}`,
        ),
        c.text('Items', (k) => k.items),
        c.text('Reason', (k) => k.reason),
        c.text('By', (k) => k.by),
        c.text('Bill', (k) => k.billNumber),
      ],
    })),
  ];

  return (
    <>
      <div className="flex flex-col gap-3 border-y border-line py-4">
        <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-3 lg:grid-cols-6">
          {figures.map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-ink-2">{label}</dt>
              <dd className="num font-display text-xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          disabled={!x}
          onClick={() => {
            downloadXlsx(
              `report-${range}.xlsx`,
              tabs.flatMap((t) => t.sheets),
            );
          }}
        >
          <Icon icon={FileSpreadsheet} size={16} />
          Whole report in Excel
        </Button>
      </div>
      {tabs.find((t) => t.key === only)?.node ?? (
        <p className="text-ink-2">Pick All outlets above to compare outlets with each other.</p>
      )}
    </>
  );
}
