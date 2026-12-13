import { fetchRewardLog, type RewardLog } from '@repo/db';
import { Segmented, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useDb } from './context.tsx';

type Range = 'today' | '7' | '30' | '90';
const RANGES: { value: Range; label: string }[] = [
  { value: 'today', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
  { value: '90', label: '90 days' },
];

const isoDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' });
const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function from(range: Range): string {
  const days = range === 'today' ? 0 : Number(range) - 1;
  return isoDay.format(new Date(Date.now() - days * 86_400_000));
}

type Row = RewardLog['rows'][number];

function State({ row }: { row: Row }) {
  if (row.status === 'redeemed') return <StatusPill tone="success">Given</StatusPill>;
  if (row.status === 'expired') return <StatusPill tone="neutral">Expired</StatusPill>;
  return <StatusPill tone="warning">Not used yet</StatusPill>;
}

/** Every reward customers earned in the dates, and what became of it. */
export function RewardsLog({ orgId }: { orgId: string }) {
  const db = useDb();
  const [range, setRange] = useState<Range>('30');
  const log = useQuery({
    queryKey: ['reward-log', orgId, range],
    queryFn: () => fetchRewardLog(db, { orgId, from: from(range), to: isoDay.format(new Date()) }),
  });
  const data = log.data;

  return (
    <section aria-labelledby="rewards" className="flex flex-col gap-4">
      <div>
        <h2 id="rewards" className="text-xl font-semibold">
          Rewards
        </h2>
        <p className="text-ink-2">Free rewards customers earned, and when they were given.</p>
      </div>
      <Segmented label="Earned in" value={range} options={RANGES} onChange={setRange} />
      {data ? (
        <>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-3 border-y border-line py-4 sm:grid-cols-4">
            {(
              [
                ['Earned', data.earned],
                ['Given', data.used],
                ['Not used yet', data.waiting],
                ['Expired', data.expired],
              ] as const
            ).map(([label, n]) => (
              <div key={label}>
                <dt className="text-sm text-ink-2">{label}</dt>
                <dd className="num font-display text-xl font-semibold">{n}</dd>
              </div>
            ))}
          </dl>
          {data.rows.length === 0 ? (
            <p className="text-ink-2">No rewards earned in these dates yet.</p>
          ) : (
            <ul className="flex flex-col">
              {data.rows.map((r) => (
                <li
                  key={r.id}
                  className="flex flex-wrap items-center gap-3 border-b border-line py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">
                      {r.title} · {r.customer}
                    </p>
                    <p className="num text-sm text-ink-2">
                      {[
                        `+91 ${r.phone}`,
                        r.outlet,
                        `earned ${when.format(new Date(r.unlockedAt))}`,
                        r.redeemedAt
                          ? `given ${when.format(new Date(r.redeemedAt))}${r.redeemedBy ? ` by ${r.redeemedBy}` : ''}`
                          : null,
                        r.billNumber ? `bill ${r.billNumber}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <State row={r} />
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <p className="text-ink-2">{log.isError ? 'Couldn’t load rewards.' : 'Loading…'}</p>
      )}
    </section>
  );
}
