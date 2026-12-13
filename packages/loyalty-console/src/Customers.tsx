import { fetchCardholders } from '@repo/db';
import { Button, Input, Select } from '@repo/ui';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useDb } from './context.tsx';
import type { ConsoleOutlet } from './LoyaltySettings.tsx';

const PAGE = 50;
const day = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

/** Cardholders at the outlets you run, most recently stamped first. */
export function Customers({ orgId, outlets }: { orgId: string; outlets: ConsoleOutlet[] }) {
  const db = useDb();
  const [search, setSearch] = useState('');
  const [outletId, setOutletId] = useState('');
  const [page, setPage] = useState(0);
  const list = useQuery({
    queryKey: ['loyalty-cardholders', orgId, outletId, search.trim(), page],
    placeholderData: keepPreviousData,
    queryFn: () =>
      fetchCardholders(db, {
        orgId,
        outletId: outletId || null,
        search: search.trim(),
        limit: PAGE,
        offset: page * PAGE,
      }),
  });
  const total = list.data?.total ?? 0;
  const rows = list.data?.rows ?? [];

  return (
    <section aria-labelledby="customers" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="customers" className="text-xl font-semibold">
          Customers
        </h2>
        {list.data ? (
          <p className="num text-ink-2">
            {total} {total === 1 ? 'card' : 'cards'}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <Input
          label="Search"
          placeholder="Name or last digits"
          value={search}
          className="w-64"
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(0);
          }}
        />
        {outlets.length > 1 ? (
          <Select
            label="Outlet"
            value={outletId}
            options={[
              { value: '', label: 'All outlets' },
              ...outlets.map((o) => ({ value: o.id, label: o.name })),
            ]}
            onChange={(e) => {
              setOutletId(e.target.value);
              setPage(0);
            }}
          />
        ) : null}
      </div>
      {list.isError ? (
        <p className="text-ink-2">Couldn’t load customers.</p>
      ) : rows.length === 0 ? (
        <p className="text-ink-2">
          {list.isPending
            ? 'Loading…'
            : search
              ? 'No one matches that.'
              : 'No cards yet. Customers get one with their first stamp.'}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[40rem] text-left">
            <thead className="border-b border-line-strong text-sm text-ink-2">
              <tr>
                <th className="py-2 pr-3 font-medium">Name</th>
                <th className="py-2 pr-3 font-medium">Number</th>
                {outlets.length > 1 ? <th className="py-2 pr-3 font-medium">Outlet</th> : null}
                <th className="py-2 pr-3 text-right font-medium">Stamps</th>
                <th className="py-2 pr-3 text-right font-medium">All time</th>
                <th className="py-2 pr-3 font-medium">Last stamp</th>
                <th className="py-2 font-medium">Reward</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.cardId} className="border-b border-line">
                  <td className="py-2.5 pr-3 font-medium">{r.name}</td>
                  <td className="num py-2.5 pr-3">+91 {r.phone}</td>
                  {outlets.length > 1 ? <td className="py-2.5 pr-3">{r.outlet}</td> : null}
                  <td className="num py-2.5 pr-3 text-right">{r.stamps}</td>
                  <td className="num py-2.5 pr-3 text-right">{r.lifetimeStamps}</td>
                  <td className="num py-2.5 pr-3">
                    {r.lastStampAt ? day.format(new Date(r.lastStampAt)) : 'None yet'}
                  </td>
                  <td className="py-2.5">
                    {r.rewardsWaiting > 0
                      ? r.rewardsWaiting === 1
                        ? '1 not used'
                        : `${String(r.rewardsWaiting)} not used`
                      : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {total > PAGE ? (
        <div className="flex items-center gap-3">
          <Button
            variant="secondary"
            size="lg"
            disabled={page === 0}
            onClick={() => {
              setPage(page - 1);
            }}
          >
            Newer
          </Button>
          <span className="num text-sm text-ink-2">
            {page * PAGE + 1}–{Math.min(total, (page + 1) * PAGE)} of {total}
          </span>
          <Button
            variant="secondary"
            size="lg"
            disabled={(page + 1) * PAGE >= total}
            onClick={() => {
              setPage(page + 1);
            }}
          >
            Older
          </Button>
        </div>
      ) : null}
    </section>
  );
}
