import { useNavigate } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import {
  api,
  fetchCard,
  problem,
  type ClaimReply,
  type SuggestReply,
  type TapReply,
} from '../lib/api.ts';

// What an NFC tap (/s/…) or a QR scan (/q/…) opens (LOYALTY_SPEC §3, §5): the tap or code is
// checked once and turned into a single-use intent; the customer (a quiet guest account the
// first time) claims it, and lands on their card. First time, they confirm the number the
// cashier just typed ("Is this your number?"), or type it themselves.

/** What the loyalty-stamp function's "tap" action is sent: an NFC tap's t and m, or a QR code. */
export type TapRequest = { token: string; m: string } | { q: string };

type State =
  | { kind: 'working' }
  | { kind: 'confirm'; intentId: string; shop: string; hint: string; name: string | null }
  | { kind: 'profile'; intentId: string; shop: string }
  | { kind: 'problem'; message: string; slug?: string };

/** A tap's intent, kept for this tab: a reload mid-way claims it instead of tapping again. */
const remembered = (m: string) => `imprint.tap.${m}`;

/**
 * `memo` names this tap for the tab (the NFC counter block, or the QR code): a reload mid-way
 * claims the same intent instead of tapping again.
 */
export function TapFlow({ request, memo: m }: { request: TapRequest; memo: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<State>({ kind: 'working' });
  const started = useRef(false);

  /** First time here: offer the number on the newest bill, else the form. */
  const firstTime = async (intentId: string) => {
    const slug = readIntent(m)?.slug ?? '';
    const [card, suggestion] = await Promise.all([
      slug ? fetchCard(slug).catch(() => null) : null,
      api
        .fn<SuggestReply>('loyalty-stamp', { action: 'suggest', intentId })
        .catch((): SuggestReply => ({ none: true })),
    ]);
    const shop = card?.merchant.name ?? 'this café';
    if ('hint' in suggestion) {
      setState({ kind: 'confirm', intentId, shop, ...suggestion });
    } else {
      setState({ kind: 'profile', intentId, shop });
    }
  };

  const claim = async (intentId: string) => {
    finish(intentId, await api.fn<ClaimReply>('loyalty-stamp', { action: 'claim', intentId }));
  };

  const take = async (intentId: string, hint: string, name: string) => {
    finish(
      intentId,
      await api.fn<ClaimReply>('loyalty-stamp', { action: 'take', intentId, hint, name }),
    );
  };

  const finish = (intentId: string, r: ClaimReply) => {
    if ('error' in r) {
      if (r.error === 'needs_profile' || r.error === 'changed') {
        void firstTime(intentId);
        return;
      }
      setState({ kind: 'problem', message: r.message, ...slugOf(m) });
      return;
    }
    sessionStorage.removeItem(remembered(m));
    if (r.status === 'rejected') {
      setState({
        kind: 'problem',
        message: r.message ?? 'This stamp wasn’t given.',
        slug: r.slug,
      });
      return;
    }
    const added = r.status === 'approved' && !r.repeat ? (r.stampsAdded ?? 0) : 0;
    void navigate({
      to: '/c/$merchantSlug',
      params: { merchantSlug: r.slug },
      search: { ...(added > 0 ? { added } : {}), ...(r.outletId ? { o: r.outletId } : {}) },
      replace: true,
    });
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const run = async () => {
      let intent = readIntent(m);
      if (!intent) {
        const tap = await api.fn<TapReply>('loyalty-stamp', { action: 'tap', ...request });
        if ('error' in tap) {
          setState({ kind: 'problem', message: tap.message });
          return;
        }
        intent = tap;
        sessionStorage.setItem(remembered(m), JSON.stringify(tap));
      }
      await api.ensureSession();
      await claim(intent.intentId);
    };
    run().catch((e: unknown) => {
      setState({ kind: 'problem', message: problem(e), ...slugOf(m) });
    });
    // Once per page: a tap is single-use.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-5 bg-canvas px-5 py-10 text-ink">
      {state.kind === 'working' ? <p className="text-ink-2">Collecting your stamp…</p> : null}
      {state.kind === 'confirm' ? (
        <Confirm
          shop={state.shop}
          hint={state.hint}
          name={state.name}
          onYes={async (name) => {
            setState({ kind: 'working' });
            await take(state.intentId, state.hint, name).catch((e: unknown) => {
              setState({ kind: 'problem', message: problem(e), ...slugOf(m) });
            });
          }}
          onNo={() => {
            setState({ kind: 'profile', intentId: state.intentId, shop: state.shop });
          }}
        />
      ) : null}
      {state.kind === 'profile' ? (
        <Profile
          shop={state.shop}
          onSaved={async () => {
            setState({ kind: 'working' });
            await claim(state.intentId).catch((e: unknown) => {
              setState({ kind: 'problem', message: problem(e), ...slugOf(m) });
            });
          }}
        />
      ) : null}
      {state.kind === 'problem' ? (
        <div className="flex flex-col items-start gap-3">
          <h1 className="text-xl font-semibold">No stamp this time</h1>
          <p role="alert" className="text-ink-2">
            {state.message}
          </p>
          {state.slug ? (
            <a
              href={`/c/${state.slug}`}
              className="mt-2 inline-flex min-h-12 items-center rounded-md border border-line-strong px-5 font-medium"
            >
              Open your card
            </a>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}

function readIntent(m: string): { intentId: string; slug: string } | null {
  try {
    const raw = sessionStorage.getItem(remembered(m));
    return raw ? (JSON.parse(raw) as { intentId: string; slug: string }) : null;
  } catch {
    return null;
  }
}

function slugOf(m: string): { slug?: string } {
  const slug = readIntent(m)?.slug;
  return slug ? { slug } : {};
}

/** First time: the number the cashier just typed, masked. One tap and the card is theirs. */
function Confirm({
  shop,
  hint,
  name,
  onYes,
  onNo,
}: {
  shop: string;
  hint: string;
  name: string | null;
  onYes: (name: string) => Promise<void>;
  onNo: () => void;
}) {
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = name !== null || typed.trim().length > 0;

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void onYes(typed.trim());
      }}
    >
      <div>
        <h1 className="font-display text-2xl font-semibold">Your {shop} card</h1>
        <p className="mt-1 text-ink-2">
          {name ? `${name}, is this your number?` : 'Is this your number?'}
        </p>
      </div>
      <p
        className="num font-display text-2xl font-semibold tracking-wider"
        aria-label={`Number ${hint}`}
      >
        {hint}
      </p>
      {name === null ? (
        <label className="flex flex-col gap-1.5">
          <span className="font-medium">Your name</span>
          <input
            className="min-h-12 rounded-md border border-line-strong bg-surface px-3 text-lg"
            autoComplete="name"
            maxLength={80}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
            }}
          />
        </label>
      ) : null}
      <div className="flex flex-col gap-3">
        <button
          type="submit"
          disabled={!ready || busy}
          className="min-h-12 rounded-md bg-accent px-5 text-lg font-medium text-on-accent disabled:opacity-50"
        >
          {busy ? 'Collecting…' : 'Yes, that’s me'}
        </button>
        <button
          type="button"
          disabled={busy}
          className="min-h-12 rounded-md border border-line-strong px-5 text-lg font-medium"
          onClick={onNo}
        >
          No, it’s not
        </button>
      </div>
      <p className="text-sm text-ink-2">Only {shop} sees your name and number.</p>
    </form>
  );
}

/** First time, when there's no bill to offer: name and number. */
function Profile({ shop, onSaved }: { shop: string; onSaved: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const valid = name.trim().length > 0 && /^[6-9]\d{9}$/.test(phone);

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setError('');
        api
          .rpc('loyalty_save_profile', { p_name: name.trim(), p_phone: phone })
          .then(onSaved)
          .catch((err: unknown) => {
            setError(problem(err));
            setBusy(false);
          });
      }}
    >
      <div>
        <h1 className="font-display text-2xl font-semibold">Your {shop} card</h1>
        <p className="mt-1 text-ink-2">Once only: your name and number, and the stamp is yours.</p>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Your name</span>
        <input
          className="min-h-12 rounded-md border border-line-strong bg-surface px-3 text-lg"
          autoComplete="name"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="font-medium">Mobile number</span>
        <span className="flex min-h-12 items-center rounded-md border border-line-strong bg-surface">
          <span className="num pl-3 text-lg text-ink-2">+91</span>
          <input
            className="num min-h-12 flex-1 bg-transparent px-2 text-lg outline-none"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={10}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
            }}
          />
        </span>
      </label>
      {error ? (
        <p role="alert" className="text-danger">
          {error}
        </p>
      ) : null}
      <button
        type="submit"
        disabled={!valid || busy}
        className="min-h-12 rounded-md bg-accent px-5 text-lg font-medium text-on-accent disabled:opacity-50"
      >
        {busy ? 'Saving…' : 'Collect my stamp'}
      </button>
      <p className="text-sm text-ink-2">Only {shop} sees your name and number.</p>
    </form>
  );
}
