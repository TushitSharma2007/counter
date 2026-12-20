// The Reports page: every report in groups, a search, and the owner's starred favourites first.
// A card opens that report (or the page it lives on).
import { cx, Icon, Input } from '@repo/ui';
import { Link } from '@tanstack/react-router';
import { ChevronRight, Star } from 'lucide-react';
import { useState } from 'react';
import { loadFavourites, REPORT_GROUPS, saveFavourites, type ReportEntry } from './catalog.ts';

export function ReportsHub() {
  const [query, setQuery] = useState('');
  const [favourites, setFavourites] = useState(loadFavourites);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (e: ReportEntry) =>
    words.every((w) => `${e.title} ${e.about}`.toLowerCase().includes(w));
  const toggle = (id: string) => {
    const next = favourites.includes(id) ? favourites.filter((f) => f !== id) : [...favourites, id];
    setFavourites(next);
    saveFavourites(next);
  };
  const all = REPORT_GROUPS.flatMap((g) => g.reports);
  const starred = favourites
    .map((id) => all.find((e) => e.id === id))
    .filter((e): e is ReportEntry => e !== undefined && matches(e));
  const groups = REPORT_GROUPS.map((g) => ({ ...g, reports: g.reports.filter(matches) })).filter(
    (g) => g.reports.length > 0,
  );

  return (
    <div className="flex flex-col gap-6">
      <Input
        label="Find a report"
        hideLabel
        type="search"
        placeholder="Find a report: GST, staff, items…"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
        }}
        className="max-w-md"
      />

      <section aria-label="Favourites">
        <h2 className="mb-2 text-sm font-medium tracking-wide text-ink-2 uppercase">Favourites</h2>
        {starred.length === 0 ? (
          <p className="rounded-lg border border-dashed border-line-strong px-4 py-4 text-sm text-ink-2">
            {words.length > 0
              ? 'No starred report matches.'
              : 'Star the reports you open most and they stay up here.'}
          </p>
        ) : (
          <Cards entries={starred} favourites={favourites} onToggle={toggle} />
        )}
      </section>

      {groups.map((g) => (
        <section key={g.title} aria-label={g.title}>
          <h2 className="mb-2 text-sm font-medium tracking-wide text-ink-2 uppercase">{g.title}</h2>
          <Cards entries={g.reports} favourites={favourites} onToggle={toggle} />
        </section>
      ))}
      {groups.length === 0 ? (
        <p className="text-ink-2">No report matches &ldquo;{query}&rdquo;.</p>
      ) : null}
    </div>
  );
}

function Cards({
  entries,
  favourites,
  onToggle,
}: {
  entries: ReportEntry[];
  favourites: string[];
  onToggle: (id: string) => void;
}) {
  return (
    <ul className="grid overflow-hidden rounded-lg border border-line bg-surface sm:grid-cols-2 xl:grid-cols-3">
      {entries.map((e) => {
        const starred = favourites.includes(e.id);
        const body = (
          <>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{e.title}</span>
              <span className="block text-sm text-ink-2">{e.about}</span>
            </span>
            <Icon icon={ChevronRight} size={18} className="shrink-0 text-ink-2" />
          </>
        );
        const linkClass = 'flex min-h-20 flex-1 items-center gap-3 py-3 pr-3 pl-4 active:bg-sunken';
        return (
          <li key={e.id} className="-mr-px -mb-px flex items-stretch border-r border-b border-line">
            {e.key ? (
              <Link to="/reports" search={{ r: e.key }} className={linkClass}>
                {body}
              </Link>
            ) : e.to ? (
              <Link to={e.to} className={linkClass}>
                {body}
              </Link>
            ) : null}
            <button
              type="button"
              aria-pressed={starred}
              aria-label={`${starred ? 'Unstar' : 'Star'} ${e.title}`}
              onClick={() => {
                onToggle(e.id);
              }}
              className="grid w-12 shrink-0 place-items-center text-ink-2 active:bg-sunken"
            >
              <Icon icon={Star} size={18} className={cx(starred && 'fill-current text-warning')} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
