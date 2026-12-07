import {
  customerBills,
  listCustomers,
  listManagedOutlets,
  saveCustomer,
  type Customer,
  type Segment,
} from '@repo/db';
import {
  Button,
  formatINR,
  Icon,
  Input,
  Segmented,
  Sheet,
  SheetContent,
  StatusPill,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  toast,
  type StatusTone,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, MessageCircle, Users } from 'lucide-react';
import { useState } from 'react';
import { DuesPanel } from '../customers/DuesPanel.tsx';
import { downloadCsv, rupees } from '../lib/csv.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';

// Customers (CLAUDE.md §5 item 10): who comes back, how often, what they spend. PC first.
export const Route = createFileRoute('/customers')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: CustomersPage,
});

const SEGMENT: Record<Segment, { label: string; tone: StatusTone; hint: string }> = {
  new: { label: 'New', tone: 'accent', hint: 'First visit in the last 30 days' },
  regular: { label: 'Regular', tone: 'success', hint: '3 or more visits in 60 days' },
  occasional: { label: 'Occasional', tone: 'neutral', hint: 'Comes now and then' },
  lapsed: { label: 'Lapsed', tone: 'warning', hint: 'No visit for 45 days' },
};
const dayFmt = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const day = (iso: string) => dayFmt.format(new Date(`${iso}T00:00:00Z`));
const PAGE = 100;

function CustomersPage() {
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const orgId = outlets.data?.[0]?.orgId ?? '';
  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<Segment | 'all'>('all');
  const [page, setPage] = useState(0);
  const [open, setOpen] = useState<Customer>();
  const [view, setView] = useState<'everyone' | 'dues'>('everyone');

  const list = useQuery({
    queryKey: ['customers', orgId, search.trim(), segment, page],
    enabled: orgId !== '',
    queryFn: () =>
      listCustomers(db, {
        orgId,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(segment !== 'all' ? { segment } : {}),
        limit: PAGE,
        offset: page * PAGE,
      }),
  });
  const counts = list.data?.segments ?? {};
  const all = Object.values(counts).reduce((s, n) => s + n, 0);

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
        <span className="ml-2 font-display text-lg font-semibold">Customers</span>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-5">
        <Segmented
          label="Show"
          value={view}
          options={[
            { value: 'everyone', label: 'Everyone' },
            { value: 'dues', label: 'Dues' },
          ]}
          onChange={setView}
          className="sm:w-80"
        />
        {view === 'dues' ? (
          <DuesPanel orgId={orgId} />
        ) : (
          <>
            <p className="text-ink-2">
              Everyone whose number was taken on a bill. Ask for it at the counter to see who comes
              back.
            </p>
            <div className="flex flex-wrap items-center gap-3">
              <Input
                label="Search customers"
                hideLabel
                type="search"
                placeholder="Name or number"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(0);
                }}
                className="w-full sm:w-72"
              />
              <div className="overflow-x-auto">
                <Segmented
                  label="Group"
                  value={segment}
                  options={[
                    { value: 'all', label: `All ${all > 0 ? String(all) : ''}`.trim() },
                    ...(['regular', 'new', 'occasional', 'lapsed'] as const).map((s) => ({
                      value: s,
                      label: `${SEGMENT[s].label}${counts[s] ? ` ${String(counts[s])}` : ''}`,
                    })),
                  ]}
                  onChange={(v) => {
                    setSegment(v);
                    setPage(0);
                  }}
                  className="min-w-[32rem]"
                />
              </div>
              <Button
                size="sm"
                variant="secondary"
                disabled={(list.data?.customers.length ?? 0) === 0}
                onClick={() => {
                  downloadCsv(
                    'customers.csv',
                    [
                      'Phone',
                      'Name',
                      'Group',
                      'Visits',
                      'Spend',
                      'First visit',
                      'Last visit',
                      'Note',
                    ],
                    (list.data?.customers ?? []).map((c) => [
                      c.phone,
                      c.name,
                      SEGMENT[c.segment].label,
                      c.visits,
                      rupees(c.spendPaise),
                      c.firstVisit,
                      c.lastVisit,
                      c.note,
                    ]),
                  );
                }}
              >
                CSV
              </Button>
            </div>
            {segment !== 'all' ? (
              <p className="text-sm text-ink-2">{SEGMENT[segment].hint}.</p>
            ) : null}

            {list.isPending ? <p className="text-ink-2">Loading…</p> : null}
            {list.data?.customers.length === 0 ? (
              <div className="flex flex-col items-start gap-2 py-8 text-ink-2">
                <Icon icon={Users} size={24} />
                <p>
                  {search || segment !== 'all'
                    ? 'Nobody matches that.'
                    : 'No customers yet. Type the customer’s number on the bill to start.'}
                </p>
              </div>
            ) : null}
            {list.data && list.data.customers.length > 0 ? (
              <Table aria-label="Customers">
                <THead>
                  <Tr>
                    <Th>Customer</Th>
                    <Th>Group</Th>
                    <Th numeric>Visits</Th>
                    <Th numeric>Spent</Th>
                    <Th numeric>Average</Th>
                    <Th>Last visit</Th>
                  </Tr>
                </THead>
                <TBody>
                  {list.data.customers.map((c) => (
                    <Tr
                      key={c.phone}
                      className="cursor-pointer hover:bg-sunken"
                      onClick={() => {
                        setOpen(c);
                      }}
                    >
                      <Td>
                        <button type="button" className="text-left">
                          <span className="block font-medium">{c.name ?? 'No name yet'}</span>
                          <span className="num block text-sm text-ink-2">+91 {c.phone}</span>
                        </button>
                      </Td>
                      <Td>
                        <StatusPill tone={SEGMENT[c.segment].tone} className="!h-6">
                          {SEGMENT[c.segment].label}
                        </StatusPill>
                      </Td>
                      <Td numeric>{c.visits}</Td>
                      <Td numeric>{formatINR(c.spendPaise)}</Td>
                      <Td numeric>{formatINR(Math.round(c.spendPaise / c.visits / 100) * 100)}</Td>
                      <Td className="whitespace-nowrap text-ink-2">{day(c.lastVisit)}</Td>
                    </Tr>
                  ))}
                </TBody>
              </Table>
            ) : null}
            {list.data && list.data.total > PAGE ? (
              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page === 0}
                  onClick={() => {
                    setPage(page - 1);
                  }}
                >
                  Newer
                </Button>
                <span className="num text-sm text-ink-2">
                  {page * PAGE + 1}–{Math.min((page + 1) * PAGE, list.data.total)} of{' '}
                  {list.data.total}
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={(page + 1) * PAGE >= list.data.total}
                  onClick={() => {
                    setPage(page + 1);
                  }}
                >
                  Older
                </Button>
              </div>
            ) : null}
          </>
        )}
      </main>

      <Sheet
        open={open !== undefined}
        onOpenChange={(next) => {
          if (!next) setOpen(undefined);
        }}
      >
        {open ? (
          <SheetContent side="right" title={open.name ?? `+91 ${open.phone}`} className="!max-w-lg">
            <CustomerDetail
              key={open.phone}
              customer={open}
              orgId={orgId}
              onSaved={() => {
                setOpen(undefined);
              }}
            />
          </SheetContent>
        ) : null}
      </Sheet>
    </div>
  );
}

function CustomerDetail({
  customer,
  orgId,
  onSaved,
}: {
  customer: Customer;
  orgId: string;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(customer.name ?? '');
  const [note, setNote] = useState(customer.note ?? '');
  const [busy, setBusy] = useState(false);
  const bills = useQuery({
    queryKey: ['customer-bills', orgId, customer.phone],
    queryFn: () => customerBills(db, orgId, customer.phone),
  });

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-2">
        <StatusPill tone={SEGMENT[customer.segment].tone}>
          {SEGMENT[customer.segment].label}
        </StatusPill>
        <span className="num text-ink-2">
          +91 {customer.phone} · {customer.visits} visits · {formatINR(customer.spendPaise)} · since{' '}
          {day(customer.firstVisit)}
        </span>
      </div>
      <Button size="md" variant="secondary" className="self-start" asChild>
        <a href={`https://wa.me/91${customer.phone}`} target="_blank" rel="noreferrer">
          <Icon icon={MessageCircle} size={18} />
          WhatsApp
        </a>
      </Button>
      <div className="flex flex-col gap-3">
        <Input
          label="Name"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Input
          label="Note"
          placeholder="e.g. likes less sugar, birthday 12 March"
          maxLength={300}
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        <Button
          variant="primary"
          busy={busy}
          className="self-start"
          onClick={() => {
            setBusy(true);
            saveCustomer(db, { orgId, phone: customer.phone, name, note }).then(
              () => {
                toast({ title: 'Customer saved', tone: 'success' });
                void queryClient.invalidateQueries({ queryKey: ['customers'] });
                onSaved();
              },
              () => {
                setBusy(false);
                toast({ title: 'Couldn’t save', tone: 'danger' });
              },
            );
          }}
        >
          Save
        </Button>
      </div>
      <section aria-label="Visits" className="flex flex-col">
        <h3 className="border-b border-line-strong pb-1 font-semibold">Visits</h3>
        {bills.isPending ? <p className="py-3 text-ink-2">Loading…</p> : null}
        <ul>
          {(bills.data ?? []).map((b) => (
            <li key={b.id} className="border-b border-line py-2 last:border-0">
              <p className="flex justify-between gap-3">
                <span>
                  {day(b.businessDate)} · {b.outletName}
                </span>
                <span className="num font-medium">{formatINR(b.totalPaise)}</span>
              </p>
              <p className="truncate text-sm text-ink-2">{b.items}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
