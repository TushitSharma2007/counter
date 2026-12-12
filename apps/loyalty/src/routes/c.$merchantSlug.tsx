import { tiersForOutlet } from '@repo/loyalty-core/outlet';
import { rewardTitle } from '@repo/loyalty-core/titles';
import { createFileRoute, useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import { StampCard, type CardDesign } from '../card/StampCard.tsx';
import { fetchCard, problem, type CardView } from '../lib/api.ts';

// The customer's card: the first route, held to the 120 KB gzipped JS budget
// (scripts/check-bundle-size.js). No form library, no schema library, no query library.

interface Search {
  /** Stamps just added by a tap: they arrive with the animation. */
  added?: number;
  /** The outlet whose card to show first (each outlet runs its own card). */
  o?: string;
}

export const Route = createFileRoute('/c/$merchantSlug')({
  validateSearch: (s: Record<string, unknown>): Search => {
    const added = Number(s.added);
    return {
      ...(Number.isInteger(added) && added > 0 && added < 20 ? { added } : {}),
      ...(typeof s.o === 'string' && /^[0-9a-f-]{36}$/.test(s.o) ? { o: s.o } : {}),
    };
  },
  component: CardPage,
});

const DESIGN: CardDesign = {
  cardName: 'Loyalty card',
  bgColor: '#fffdf9',
  inkColor: '#2c4a7c',
  stampIcon: 'cup',
  slotsShape: 'circle',
};
const WAIT_MS = 4_000;

const day = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

function CardPage() {
  const { merchantSlug } = Route.useParams();
  const { added, o } = Route.useSearch();
  const navigate = useNavigate();
  const [view, setView] = useState<CardView | null | undefined>();
  const [picked, setPicked] = useState(o);
  const [error, setError] = useState('');
  const [arriving, setArriving] = useState(added ?? 0);
  const [note, setNote] = useState('');

  const shown = useRef<CardView | null | undefined>(undefined);

  // Load the card, and while a stamp waits for the counter, look again every few seconds.
  const waiting = Boolean(view?.pending);
  useEffect(() => {
    let live = true;
    const look = () => {
      fetchCard(merchantSlug)
        .then((next) => {
          if (!live) return;
          const prev = shown.current;
          // A waiting stamp was decided at the counter: stamp it in, or say it wasn't approved.
          if (prev?.pending && next && !next.pending) {
            const gained = lifetime(next) - lifetime(prev);
            if (gained > 0) setArriving(gained);
            else
              setNote('The counter didn’t approve that stamp. Ask them if you think it’s wrong.');
          }
          shown.current = next;
          setView(next);
          setError('');
        })
        .catch((e: unknown) => {
          if (live) setError(problem(e));
        });
    };
    if (shown.current === undefined || waiting) look();
    const timer = waiting ? window.setInterval(look, WAIT_MS) : undefined;
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [merchantSlug, waiting]);

  if (view === undefined) {
    return (
      <Page>
        <p className="text-ink-2">{error || 'Opening your card…'}</p>
      </Page>
    );
  }
  if (view === null) {
    return (
      <Page>
        <h1 className="text-xl font-semibold">We can’t find this café</h1>
        <p className="mt-1 text-ink-2">Check the link, or tap the stamp at the counter again.</p>
      </Page>
    );
  }

  const program = view.program;
  const design: CardDesign = { ...DESIGN, ...(program?.design ?? {}) };
  const outlets = view.merchant.outlets;
  // The card to show: the one just tapped, else the one waiting, else the latest.
  const outletId =
    picked ?? view.pending?.outletId ?? view.cards[0]?.outletId ?? outlets[0]?.id ?? '';
  const outlet = outlets.find((x) => x.id === outletId);
  const card = view.cards.find((c) => c.outletId === outletId);
  const tiers = tiersForOutlet(program?.tiers ?? [], outlet?.stampsNeeded);
  const slots = Math.max(1, ...tiers.map((t) => t.at));
  const stamps = card?.stamps ?? 0;
  const next = tiers.find((t) => t.at > stamps);
  const others = view.cards.filter((c) => c.outletId !== outletId);
  const rewards = view.rewards.filter((r) => r.outletId === outletId);
  const pendingHere = view.pending?.outletId === outletId;

  return (
    <Page>
      <header>
        <h1 className="font-display text-2xl font-semibold">{view.merchant.name}</h1>
        <p className="text-ink-2">
          {[outlets.length > 1 ? outlet?.name : null, view.me?.name].filter(Boolean).join(' · ')}
        </p>
      </header>

      <StampCard
        design={design}
        slots={slots}
        filled={stamps}
        arriving={arriving}
        onArrived={() => {
          setArriving(0);
          // A refresh or the back button never plays it again.
          void navigate({ to: '.', search: picked ? { o: picked } : {}, replace: true });
        }}
      />

      <p className="num text-lg font-medium" aria-live="polite">
        {!card
          ? 'Tap the stamp at the counter to collect your first stamp.'
          : next
            ? `${String(next.at - stamps)} more for ${rewardTitle(next.reward).replace(/^Free /, 'a free ')}`
            : 'Your card is full. Your reward is below.'}
      </p>

      {pendingHere ? (
        <div role="status" className="rounded-md border border-line bg-surface p-4">
          <p className="font-medium">Waiting for the counter</p>
          <p className="mt-1 text-ink-2">
            Your stamp shows here as soon as they approve it. Keep this page open.
          </p>
        </div>
      ) : null}
      {note ? (
        <p role="status" className="text-ink-2">
          {note}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}

      {rewards.length > 0 ? (
        <section aria-labelledby="rewards" className="flex flex-col gap-3">
          <h2 id="rewards" className="text-lg font-semibold">
            Your rewards
          </h2>
          {rewards.map((r) => (
            <div key={r.id} className="rounded-md border border-line bg-surface p-4">
              <p className="font-medium">{r.title}</p>
              <p
                className="num mt-2 font-display text-3xl tracking-[0.2em]"
                aria-label={`Code ${r.code}`}
              >
                {r.code}
              </p>
              <p className="mt-1 text-sm text-ink-2">
                Show this code at the counter
                {outlets.length > 1 && outlet ? ` at ${outlet.name}` : ''}.
                {r.expiresAt ? ` Use it by ${day.format(new Date(r.expiresAt))}.` : ''}
              </p>
            </div>
          ))}
        </section>
      ) : null}

      {others.length > 0 ? (
        <section aria-labelledby="others" className="flex flex-col">
          <h2 id="others" className="text-lg font-semibold">
            Your other cards
          </h2>
          {others.map((c) => {
            const at = outlets.find((x) => x.id === c.outletId);
            const needed = tiersForOutlet(program?.tiers ?? [], at?.stampsNeeded).at(-1)?.at ?? 0;
            return (
              <button
                key={c.id}
                type="button"
                className="flex min-h-12 items-center justify-between border-b border-line py-2 text-left"
                onClick={() => {
                  setArriving(0);
                  setPicked(c.outletId);
                }}
              >
                <span className="font-medium">{at?.name ?? 'Another outlet'}</span>
                <span className="num text-ink-2">
                  {String(c.stamps)} of {String(needed)}
                </span>
              </button>
            );
          })}
        </section>
      ) : null}

      {outlets.length > 0 ? (
        <footer className="mt-auto border-t border-line pt-4 text-sm text-ink-2">
          {outlets.map((x) => [x.name, x.city].filter(Boolean).join(', ')).join(' · ')}
          {outlets.length > 1 ? (
            <span className="mt-1 block">Each outlet has its own card.</span>
          ) : null}
        </footer>
      ) : null}
    </Page>
  );
}

function lifetime(v: CardView | null | undefined): number {
  return (v?.cards ?? []).reduce((sum, c) => sum + c.lifetimeStamps, 0);
}

function Page({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-canvas px-5 py-8 text-ink">
      {children}
    </main>
  );
}
