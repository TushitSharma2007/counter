import type { ReactNode } from 'react';

/** Rows with a value on the right and a thin single-hue bar showing each one's share of the top. */
export function Ranked({
  title,
  rows,
  empty,
  hideTitle,
}: {
  title: string;
  /** The section is still named for screen readers; the heading is drawn by the caller. */
  hideTitle?: boolean;
  rows: { key: string; label: ReactNode; detail?: ReactNode; value: string; weight: number }[];
  empty: string;
}) {
  const max = Math.max(1, ...rows.map((r) => r.weight));
  return (
    <section aria-label={title} className="flex flex-col">
      {hideTitle ? null : <h2 className="mb-1 font-semibold">{title}</h2>}
      {rows.length === 0 ? <p className="py-3 text-sm text-ink-2">{empty}</p> : null}
      <ol>
        {rows.map((r) => (
          <li key={r.key} className="border-b border-line py-2.5 last:border-0">
            <div className="flex items-baseline justify-between gap-3">
              <span className="min-w-0 truncate">
                {r.label}
                {r.detail ? <span className="text-sm text-ink-2"> · {r.detail}</span> : null}
              </span>
              <span className="num shrink-0 font-medium">{r.value}</span>
            </div>
            <div aria-hidden className="mt-1.5 h-1 rounded-full bg-sunken">
              <div
                className="h-1 rounded-full bg-accent"
                style={{ width: `${String((r.weight / max) * 100)}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
