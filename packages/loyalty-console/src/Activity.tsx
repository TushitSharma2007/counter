import { fetchLoyaltyActivity, type LoyaltyActivity } from '@repo/db';
import { Icon, Segmented, StatusPill } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { useDb } from './context.tsx';

type Days = '1' | '7' | '30';
const RANGES: { value: Days; label: string }[] = [
  { value: '1', label: 'Today' },
  { value: '7', label: '7 days' },
  { value: '30', label: '30 days' },
];
const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});
const METHOD: Record<string, string> = {
  nfc_basic: 'Tapped',
  qr_rotating: 'Scanned',
  qr_static: 'Scanned',
};

type Row = LoyaltyActivity['recent'][number];

function State({ row }: { row: Row }) {
  if (row.status === 'approved') {
    return (
      <StatusPill tone="success">
        {row.count === 1 ? 'Stamped' : `${String(row.count)} stamps`}
      </StatusPill>
    );
  }
  if (row.status === 'pending') return <StatusPill tone="warning">Waiting</StatusPill>;
  return <StatusPill tone="neutral">No stamp</StatusPill>;
}

/** Every stamp asked for lately, and anything worth a look (LOYALTY_SPEC §6). */
export function Activity({ orgId }: { orgId: string }) {
  const db = useDb();
  const [days, setDays] = useState<Days>('7');
  const activity = useQuery({
    queryKey: ['loyalty-activity', orgId, days],
    queryFn: () => fetchLoyaltyActivity(db, { orgId, days: Number(days) }),
    refetchInterval: 60_000,
  });
  const data = activity.data;
  const worth = (data?.refused.length ?? 0) + (data?.shared.length ?? 0);

  return (
    <section aria-labelledby="activity" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="activity" className="text-xl font-semibold">
          Activity
        </h2>
        <Segmented label="Show" value={days} options={RANGES} onChange={setDays} />
      </div>

      {data && worth > 0 ? (
        <div className="flex flex-col gap-2 border-l-2 border-warning pl-4">
          <h3 className="flex items-center gap-2 font-semibold">
            <Icon icon={TriangleAlert} size={18} className="text-warning" />
            Worth a look
          </h3>
          <ul className="flex flex-col gap-1.5">
            {data.refused.map((r) => (
              <li key={`r${r.phone}`}>
                <span className="font-medium">{r.name}</span>{' '}
                <span className="num text-ink-2">+91 {r.phone}</span> was refused{' '}
                <span className="num">{r.count}</span> times.
              </li>
            ))}
            {data.shared.map((s) => (
              <li key={`s${s.customers.join()}`}>
                One phone was used by <span className="num">{s.count}</span> customers:{' '}
                <span className="font-medium">{s.customers.join(', ')}</span>.
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {activity.isError ? (
        <p className="text-ink-2">Couldn’t load activity.</p>
      ) : !data ? (
        <p className="text-ink-2">Loading…</p>
      ) : data.recent.length === 0 ? (
        <p className="text-ink-2">No stamps asked for in this time.</p>
      ) : (
        <ul className="flex flex-col">
          {data.recent.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium">
                  {r.name} <span className="num font-normal text-ink-2">+91 {r.phone}</span>
                </p>
                <p className="text-sm text-ink-2">
                  <span className="num">{when.format(new Date(r.at))}</span> · {r.outlet} ·{' '}
                  {METHOD[r.method] ?? 'Asked'}
                  {r.decidedBy ? ` · ${r.decidedBy}` : ''}
                  {r.status === 'rejected' && r.reason ? ` · ${r.reason}` : ''}
                </p>
              </div>
              <State row={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
