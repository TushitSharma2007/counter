import { createLite } from '@repo/db/lite';
import { Button, cx, Textarea } from '@repo/ui';
import { Star } from 'lucide-react';
import { useEffect, useState } from 'react';

const env = import.meta.env as Record<string, string | undefined>;
const api = createLite({
  url: env.VITE_SUPABASE_URL ?? '',
  publishableKey: env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '',
  storageKey: 'counter.feedback',
});

interface Visit {
  shop: string;
  outlet: string;
  given: boolean;
}

const WORDS = ['Poor', 'Not great', 'Okay', 'Good', 'Loved it'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** A bill made a moment ago may still be on its way from the counter. */
const LOOKS = 4;
const LOOK_AGAIN_MS = 4_000;

type State = 'loading' | 'ask' | 'missing' | 'given' | 'thanks';

export function FeedbackPage({ orderId }: { orderId: string }) {
  const [visit, setVisit] = useState<Visit>();
  const [state, setState] = useState<State>(UUID.test(orderId) ? 'loading' : 'missing');
  const [round, setRound] = useState(0);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!UUID.test(orderId)) return;
    let live = true;
    let timer: number | undefined;
    const look = (left: number) => {
      api
        .rpc<Visit | null>('feedback_for', { p_order: orderId })
        .catch(() => null)
        .then((found) => {
          if (!live) return;
          if (found) {
            setVisit(found);
            setState(found.given ? 'given' : 'ask');
          } else if (left > 1) {
            timer = window.setTimeout(() => {
              look(left - 1);
            }, LOOK_AGAIN_MS);
          } else setState('missing');
        })
        .catch(() => undefined);
    };
    look(LOOKS);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [orderId, round]);

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const taken = await api.rpc<boolean>('give_feedback', {
        p_order: orderId,
        p_rating: rating,
        p_comment: comment,
      });
      setState(taken ? 'thanks' : 'given');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t send. Try again.');
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 bg-canvas px-5 py-10 text-ink">
      {visit ? (
        <header className="border-b border-line pb-4">
          <p className="font-display text-2xl font-semibold">{visit.shop}</p>
          <p className="text-ink-2">{visit.outlet}</p>
        </header>
      ) : null}

      {state === 'loading' ? <p className="text-ink-2">Finding your bill…</p> : null}

      {state === 'missing' ? (
        <div className="flex flex-col items-start gap-4">
          <h1 className="text-xl font-semibold">We can’t find this bill</h1>
          <p className="text-ink-2">
            If you just paid, give it a minute. Bills older than two weeks can’t be rated.
          </p>
          {UUID.test(orderId) ? (
            <Button
              size="lg"
              onClick={() => {
                setState('loading');
                setRound(round + 1);
              }}
            >
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}

      {state === 'ask' ? (
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <div className="flex flex-col gap-3">
            <h1 className="text-xl font-semibold">How was it?</h1>
            <div role="radiogroup" aria-label="Your rating" className="-ml-1.5 flex">
              {WORDS.map((word, i) => (
                <button
                  key={word}
                  type="button"
                  role="radio"
                  aria-checked={rating === i + 1}
                  aria-label={`${String(i + 1)} ${i === 0 ? 'star' : 'stars'}, ${word}`}
                  onClick={() => {
                    setRating(i + 1);
                  }}
                  className="grid size-14 place-items-center"
                >
                  <Star
                    size={38}
                    strokeWidth={1.5}
                    className={cx(i < rating ? 'fill-accent text-accent' : 'text-ink-3')}
                  />
                </button>
              ))}
            </div>
            <p className="min-h-6 font-medium" aria-live="polite">
              {WORDS[rating - 1] ?? ''}
            </p>
          </div>
          <Textarea
            label="Anything they should know? (optional)"
            placeholder={rating > 0 && rating < 4 ? 'What went wrong?' : 'What did you like?'}
            rows={4}
            maxLength={500}
            value={comment}
            onChange={(e) => {
              setComment(e.target.value);
            }}
          />
          {error ? (
            <p role="alert" className="text-danger">
              {error}
            </p>
          ) : null}
          <Button type="submit" variant="accent" size="lg" busy={busy} disabled={rating === 0}>
            Send
          </Button>
          <p className="text-sm text-ink-2">Only {visit?.shop} sees this.</p>
        </form>
      ) : null}

      {state === 'thanks' ? (
        <div>
          <h1 className="text-xl font-semibold">Thank you</h1>
          <p className="mt-1 text-ink-2">{visit?.shop} will read it. See you again.</p>
        </div>
      ) : null}
      {state === 'given' ? (
        <div>
          <h1 className="text-xl font-semibold">You’ve already rated this visit</h1>
          <p className="mt-1 text-ink-2">Thank you. See you again.</p>
        </div>
      ) : null}
    </main>
  );
}
