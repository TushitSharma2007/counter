import type { CafeSummary, SubscriptionState } from '@repo/db/hq';
import {
  cx,
  formatINR,
  Input,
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
import { api } from '../api.ts';
import { GoogleCard } from '../components/GoogleCard.tsx';
import { formatDate, since, STATE } from '../lib.ts';
import { go, href } from '../route.ts';

type Filter = 'all' | SubscriptionState;

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'active', label: 'Active' },
  { value: 'grace', label: 'In grace' },
  { value: 'locked', label: 'Locked' },
  { value: 'none', label: 'No subscription' },
];

function matches(cafe: CafeSummary, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [cafe.name, cafe.customerCode, cafe.owner?.name, cafe.owner?.email, cafe.owner?.phone]
    .filter(Boolean)
    .some((v) => String(v).toLowerCase().includes(q));
}

export function CafeList() {
  const cafes = useQuery({ queryKey: ['cafes'], queryFn: api.cafes });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  const all = cafes.data ?? [];
  const shown = all.filter(
    (c) => matches(c, query) && (filter === 'all' || c.subscription.state === filter),
  );
  const count = (state: SubscriptionState) =>
    all.filter((c) => c.subscription.state === state).length;
  const due = all.reduce((s, c) => s + c.unpaidPaise, 0);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="font-display text-3xl font-semibold">Cafés</h1>
        <dl className="flex flex-wrap gap-x-8 gap-y-2">
          {[
            ['Cafés', String(all.length)],
            ['Active', String(count('active'))],
            ['In grace', String(count('grace'))],
            ['Locked', String(count('locked'))],
            ['Payments due', formatINR(due)],
          ].map(([label, value]) => (
            <div key={label}>
              <dt className="text-sm text-ink-2">{label}</dt>
              <dd className="num font-display text-xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
      </div>

      <GoogleCard />

      <div className="flex flex-wrap items-center gap-3">
        <Input
          label="Search cafés"
          hideLabel
          type="search"
          placeholder="Search by name, ID, owner or phone"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
          }}
          className="w-full sm:w-80"
        />
        <Segmented label="Show" value={filter} options={FILTERS} onChange={setFilter} />
      </div>

      {cafes.isPending ? <p className="text-ink-2">Loading cafés…</p> : null}
      {cafes.isError ? <p className="text-danger">{cafes.error.message}</p> : null}
      {cafes.data && all.length === 0 ? (
        <div className="flex flex-col items-start gap-2 py-10">
          <p className="text-lg">No cafés yet.</p>
          <p className="text-ink-2">
            Sign up your first café: its outlets, owner and subscription, in one form.
          </p>
          <a href={href({ name: 'new' })} className="font-medium text-accent underline">
            Add your first café
          </a>
        </div>
      ) : null}
      {all.length > 0 && shown.length === 0 ? (
        <p className="py-6 text-ink-2">No café matches that.</p>
      ) : null}

      {shown.length > 0 ? (
        <Table aria-label="Cafés">
          <THead>
            <Tr>
              <Th>ID</Th>
              <Th>Café</Th>
              <Th>Owner</Th>
              <Th numeric>Outlets</Th>
              <Th numeric>Tablets</Th>
              <Th numeric>Bills, 30 days</Th>
              <Th>Last bill</Th>
              <Th>Subscription</Th>
              <Th numeric>Due</Th>
            </Tr>
          </THead>
          <TBody>
            {shown.map((cafe) => (
              <Tr
                key={cafe.id}
                onClick={() => {
                  go({ name: 'cafe', id: cafe.id });
                }}
                className="cursor-pointer hover:bg-sunken"
              >
                <Td className="num font-medium whitespace-nowrap">{cafe.customerCode}</Td>
                <Td>
                  <a
                    href={href({ name: 'cafe', id: cafe.id })}
                    className="font-medium"
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                  >
                    {cafe.name}
                  </a>
                </Td>
                <Td>
                  <span className="block">{cafe.owner?.name ?? '—'}</span>
                  <span className="block text-sm text-ink-2">{cafe.owner?.email}</span>
                </Td>
                <Td numeric>{cafe.outlets}</Td>
                <Td numeric>{cafe.tablets}</Td>
                <Td numeric>{cafe.bills30}</Td>
                <Td className="whitespace-nowrap text-ink-2">
                  {cafe.lastBillAt ? since(cafe.lastBillAt) : 'Never'}
                </Td>
                <Td className="whitespace-nowrap">
                  <StatusPill tone={STATE[cafe.subscription.state].tone} className="!h-6">
                    {STATE[cafe.subscription.state].label}
                  </StatusPill>
                  {cafe.subscription.endsOn ? (
                    <span className="ml-2 text-sm text-ink-2">
                      {cafe.subscription.state === 'active' ? 'till ' : 'ended '}
                      {formatDate(cafe.subscription.endsOn)}
                    </span>
                  ) : null}
                </Td>
                <Td numeric className={cx(cafe.unpaidPaise > 0 && 'font-medium text-danger')}>
                  {cafe.unpaidPaise > 0 ? formatINR(cafe.unpaidPaise) : '—'}
                </Td>
              </Tr>
            ))}
          </TBody>
        </Table>
      ) : null}
    </div>
  );
}
