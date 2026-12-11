import {
  fetchBillingContext,
  fetchProfitAndLoss,
  getMe,
  listExpenses,
  listManagedOutlets,
  removeExpense,
  saveExpense,
  type Expense,
} from '@repo/db';
import { businessDate } from '@repo/pos-core';
import {
  Button,
  cx,
  formatINR,
  Icon,
  Segmented,
  Select,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, Plus, Wallet } from 'lucide-react';
import { useState } from 'react';
import { LedgerRow } from '../components/Ledger.tsx';
import { ExpenseDialog, type ExpenseDraft } from '../expenses/ExpenseDialog.tsx';
import { downloadCsv, rupees } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { presetRange, RANGES, type RangeKey } from '../lib/range.ts';
import { requireBackOffice } from '../lib/subscription.ts';

// Expenses and profit and loss (CLAUDE.md §5 item 8). PC first; adding an expense works on a phone.
export const Route = createFileRoute('/expenses')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: ExpensesPage,
});

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const monthFmt = new Intl.DateTimeFormat('en-IN', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
const PAID: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  bank: 'Bank',
  card: 'Card',
  cheque: 'Cheque',
};
// Custom dates live on Reports; here the presets cover the books.
const PRESETS = RANGES.filter((r) => r.value !== 'custom');

function ExpensesPage() {
  const queryClient = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const first = outlets.data?.[0];
  const orgId = first?.orgId ?? '';
  const context = useQuery({
    queryKey: ['billing-context', first?.id],
    enabled: Boolean(first),
    queryFn: () => fetchBillingContext(db, first?.id ?? ''),
  });
  const today = businessDate(new Date().toISOString(), context.data?.org.dayCloseHour ?? 4);
  const [rangeKey, setRangeKey] = useState<Exclude<RangeKey, 'custom'>>('month');
  const [outletId, setOutletId] = useState('');
  const range = presetRange(rangeKey, today);
  const isOwner = me.data?.role === 'owner';
  const [draft, setDraft] = useState<ExpenseDraft>();

  const filter = { orgId, from: range.from, to: range.to, ...(outletId ? { outletId } : {}) };
  const expenses = useQuery({
    queryKey: ['expenses', filter],
    enabled: orgId !== '',
    queryFn: () => listExpenses(db, filter),
  });
  const pnl = useQuery({
    queryKey: ['pnl', filter],
    enabled: orgId !== '',
    queryFn: () => fetchProfitAndLoss(db, filter),
  });
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['expenses'] });
    void queryClient.invalidateQueries({ queryKey: ['pnl'] });
  };

  const outletName = (id: string | null) =>
    id ? (outlets.data?.find((o) => o.id === id)?.name ?? 'Outlet') : 'Whole business';
  const list = expenses.data ?? [];
  const total = list.reduce((s, e) => s + e.amountPaise, 0);
  const byDay = new Map<string, Expense[]>();
  for (const e of list) byDay.set(e.spentOn, [...(byDay.get(e.spentOn) ?? []), e]);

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
        <span className="ml-2 font-display text-lg font-semibold">Expenses & P&L</span>
        <span className="ml-auto">
          <Button
            variant="accent"
            size="md"
            onClick={() => {
              setDraft({ spentOn: today, outletId: outletId || null });
            }}
          >
            <Icon icon={Plus} size={18} />
            <span className="hidden sm:inline">Add expense</span>
            <span className="sm:hidden">Add</span>
          </Button>
        </span>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 py-5">
        <div className="grid gap-3 md:grid-cols-[16rem_1fr]">
          <Select
            label="Outlet"
            hideLabel
            value={outletId}
            options={[
              { value: '', label: isOwner ? 'All outlets and business' : 'All my outlets' },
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
              options={PRESETS as { value: Exclude<RangeKey, 'custom'>; label: string }[]}
              onChange={setRangeKey}
              className="min-w-[30rem]"
            />
          </div>
        </div>

        <Tabs defaultValue="pnl" className="flex flex-col gap-4">
          <TabsList>
            <TabsTrigger value="pnl">Profit & loss</TabsTrigger>
            <TabsTrigger value="expenses">Expenses</TabsTrigger>
          </TabsList>

          <TabsContent value="pnl">
            {pnl.isPending ? <p className="text-ink-2">Adding it up…</p> : null}
            {pnl.isError ? (
              <p className="text-danger">Couldn&rsquo;t load. Check your connection.</p>
            ) : null}
            {pnl.data ? (
              <div className="grid gap-8 lg:grid-cols-[1fr_20rem]">
                <section aria-label="Profit and loss" className="flex flex-col gap-2">
                  <div className="rounded-lg border border-line bg-surface px-4">
                    <LedgerRow
                      label="Sales"
                      detail={`${String(pnl.data.bills)} bills, after ${formatINR(pnl.data.discountPaise)} of discounts`}
                      paise={pnl.data.salesPaise}
                    />
                    <LedgerRow
                      label="GST collected"
                      detail="Owed to the government, not income"
                      paise={pnl.data.gstPaise}
                      sign="−"
                    />
                    <LedgerRow label="Net sales" paise={pnl.data.netSalesPaise} strong />
                    <LedgerRow
                      label="Cost of items sold"
                      detail={
                        pnl.data.cogsPaise > 0
                          ? 'Stock used by recipes'
                          : 'Add recipes in Inventory to count what each item costs'
                      }
                      paise={pnl.data.cogsPaise}
                      sign="−"
                    />
                    {(pnl.data.wastagePaise ?? 0) > 0 ? (
                      <LedgerRow
                        label="Wastage"
                        detail="Stock thrown away, at cost"
                        paise={pnl.data.wastagePaise ?? 0}
                        sign="−"
                      />
                    ) : null}
                    <LedgerRow label="Gross profit" paise={pnl.data.grossProfitPaise} strong />
                    {pnl.data.platformFeesPaise > 0 ? (
                      <LedgerRow
                        label="Kept by Zomato and Swiggy"
                        detail="At the rates set under Zomato and Swiggy"
                        paise={pnl.data.platformFeesPaise}
                        sign="−"
                      />
                    ) : null}
                    {pnl.data.expenseCategories.map((c) => (
                      <LedgerRow
                        key={c.category}
                        label={c.category}
                        paise={c.amountPaise}
                        sign="−"
                      />
                    ))}
                    <LedgerRow
                      label={pnl.data.netProfitPaise >= 0 ? 'Net profit' : 'Net loss'}
                      paise={Math.abs(pnl.data.netProfitPaise)}
                      strong
                      tone={pnl.data.netProfitPaise >= 0 ? 'success' : 'danger'}
                    />
                  </div>
                  {pnl.data.expenseCategories.length === 0 ? (
                    <p className="text-sm text-ink-2">
                      No expenses in these dates. Add rent, salaries and purchases to see real
                      profit.
                    </p>
                  ) : null}
                </section>
                {pnl.data.months.length > 1 ? (
                  <section aria-label="By month" className="flex flex-col gap-1">
                    <h2 className="mb-1 font-semibold">By month</h2>
                    {pnl.data.months.map((m) => {
                      const profit = m.netSalesPaise - m.expensesPaise;
                      return (
                        <div key={m.month} className="border-b border-line py-2 last:border-0">
                          <p className="font-medium">
                            {monthFmt.format(new Date(`${m.month}-01T00:00:00Z`))}
                          </p>
                          <p className="num text-sm text-ink-2">
                            Sales {formatINR(m.netSalesPaise)} · spent {formatINR(m.expensesPaise)}{' '}
                            ·{' '}
                            <span className={profit >= 0 ? 'text-success' : 'text-danger'}>
                              {profit >= 0 ? 'profit' : 'loss'} {formatINR(Math.abs(profit))}
                            </span>
                          </p>
                        </div>
                      );
                    })}
                  </section>
                ) : null}
              </div>
            ) : null}
          </TabsContent>

          <TabsContent value="expenses">
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="num text-ink-2">
                  {list.length} {list.length === 1 ? 'expense' : 'expenses'} ·{' '}
                  <span className="font-semibold text-ink">{formatINR(total)}</span>
                </p>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={list.length === 0}
                  onClick={() => {
                    downloadCsv(
                      `expenses-${range.from}-to-${range.to}.csv`,
                      [
                        'Date',
                        'For',
                        'Category',
                        'Amount',
                        'Paid by',
                        'Paid to',
                        'Note',
                        'Added by',
                      ],
                      list.map((e) => [
                        e.spentOn,
                        outletName(e.outletId),
                        e.category,
                        rupees(e.amountPaise),
                        PAID[e.paidVia],
                        e.vendor,
                        e.note,
                        e.createdByName,
                      ]),
                    );
                  }}
                >
                  CSV
                </Button>
              </div>
              {expenses.isPending ? <p className="text-ink-2">Loading…</p> : null}
              {expenses.data?.length === 0 ? (
                <div className="flex flex-col items-start gap-2 py-8 text-ink-2">
                  <Icon icon={Wallet} size={24} />
                  <p>No expenses in these dates. Add one: rent, salaries, milk, beans.</p>
                </div>
              ) : null}
              {[...byDay].map(([day, items]) => (
                <section key={day} aria-label={dayFmt.format(new Date(`${day}T00:00:00Z`))}>
                  <h2 className="flex justify-between border-b border-line-strong pb-1 text-sm font-medium text-ink-2">
                    <span>{dayFmt.format(new Date(`${day}T00:00:00Z`))}</span>
                    <span className="num">
                      {formatINR(items.reduce((s, e) => s + e.amountPaise, 0))}
                    </span>
                  </h2>
                  <ul>
                    {items.map((e) => (
                      <li key={e.id} className="border-b border-line last:border-0">
                        <button
                          type="button"
                          disabled={e.fromDrawer}
                          title={
                            e.fromDrawer
                              ? 'Paid from the cash drawer; kept with that day'
                              : undefined
                          }
                          onClick={() => {
                            setDraft({ existing: e, spentOn: e.spentOn, outletId: e.outletId });
                          }}
                          className="flex w-full items-center gap-3 py-2.5 text-left active:bg-sunken disabled:active:bg-transparent"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-medium">
                              {e.category}
                              {e.vendor ? (
                                <span className="font-normal text-ink-2"> · {e.vendor}</span>
                              ) : null}
                            </p>
                            <p className="truncate text-sm text-ink-2">
                              {outletName(e.outletId)} · {PAID[e.paidVia]}
                              {e.note ? ` · ${e.note}` : ''}
                            </p>
                          </div>
                          <span className={cx('num font-medium')}>{formatINR(e.amountPaise)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          </TabsContent>
        </Tabs>
      </main>

      <ExpenseDialog
        draft={draft}
        orgId={orgId}
        outlets={outlets.data ?? []}
        isOwner={isOwner}
        onClose={() => {
          setDraft(undefined);
        }}
        onSave={async (input) => {
          await saveExpense(db, input);
          toast({ title: input.id ? 'Expense saved' : 'Expense added', tone: 'success' });
          setDraft(undefined);
          refresh();
        }}
        onRemove={async (id) => {
          await removeExpense(db, id);
          toast({ title: 'Expense removed', tone: 'success' });
          setDraft(undefined);
          refresh();
        }}
      />
    </div>
  );
}
