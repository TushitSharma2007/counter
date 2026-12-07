import { fetchDueList } from '@repo/db';
import { Button, formatINR, Input, PriceTag, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { downloadCsv, rupees } from '../lib/csv.ts';
import { db } from '../lib/db.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

/** Who owes the business money (bills on due), most first. Payments are taken at the counter. */
export function DuesPanel({ orgId }: { orgId: string }) {
  const [search, setSearch] = useState('');
  const list = useQuery({
    queryKey: ['due-list', orgId, search.trim()],
    enabled: orgId !== '',
    queryFn: () => fetchDueList(db, orgId, search.trim() ? { search: search.trim() } : {}),
  });
  const rows = list.data?.customers ?? [];

  return (
    <section aria-label="Dues" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
        <div>
          <p className="text-sm text-ink-2">Owed to you</p>
          <PriceTag paise={list.data?.outstandingPaise ?? 0} size="xl" />
          <p className="text-sm text-ink-2">
            {list.data ? `${String(list.data.total)} customers` : '…'} · paid back at any counter
            with Dues
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Input
            label="Search dues"
            hideLabel
            type="search"
            placeholder="Name or number"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
            }}
            className="w-full sm:w-64"
          />
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length === 0}
            onClick={() => {
              downloadCsv(
                'dues.csv',
                ['Name', 'Phone', 'On due', 'Paid back', 'Owes', 'Last bill', 'Last paid'],
                rows.map((r) => [
                  r.name ?? '',
                  r.phone,
                  rupees(r.givenPaise),
                  rupees(r.paidBackPaise),
                  rupees(r.balancePaise),
                  r.lastBill ? when.format(new Date(r.lastBill)) : '',
                  r.lastPaid ? when.format(new Date(r.lastPaid)) : '',
                ]),
              );
            }}
          >
            Download CSV
          </Button>
        </div>
      </div>

      {list.isError ? <p className="text-danger">Couldn&rsquo;t load dues.</p> : null}
      {list.data && rows.length === 0 ? (
        <p className="py-8 text-ink-2">
          Nobody owes anything. A bill goes on due when the cashier picks On due at payment.
        </p>
      ) : null}
      {rows.length > 0 ? (
        <Table>
          <THead>
            <Tr>
              <Th>Customer</Th>
              <Th className="text-right">On due</Th>
              <Th className="text-right">Paid back</Th>
              <Th className="text-right">Owes</Th>
              <Th>Last bill</Th>
              <Th>Last paid</Th>
            </Tr>
          </THead>
          <TBody>
            {rows.map((r) => (
              <Tr key={r.phone}>
                <Td>
                  <span className="font-medium">{r.name ?? 'No name'}</span>
                  <span className="num block text-sm text-ink-2">+91 {r.phone}</span>
                </Td>
                <Td className="num text-right">{formatINR(r.givenPaise)}</Td>
                <Td className="num text-right">{formatINR(r.paidBackPaise)}</Td>
                <Td
                  className={`num text-right font-semibold ${r.balancePaise > 0 ? 'text-danger' : ''}`}
                >
                  {formatINR(r.balancePaise)}
                </Td>
                <Td>{r.lastBill ? when.format(new Date(r.lastBill)) : '—'}</Td>
                <Td>{r.lastPaid ? when.format(new Date(r.lastPaid)) : '—'}</Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      ) : null}
    </section>
  );
}
