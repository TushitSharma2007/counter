import { Button, cx, Textarea } from '@repo/ui';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { api } from './api.ts';

const WORDS = ['Poor', 'Not great', 'Okay', 'Good', 'Loved it'];

/** "How was it?": one rating per bill, then a thank you. */
export function RatingForm({
  orderId,
  shop,
  given,
}: {
  orderId: string;
  shop: string;
  /** Rated already, from this phone or another. */
  given: boolean;
}) {
  const [state, setState] = useState<'ask' | 'given' | 'thanks'>(given ? 'given' : 'ask');
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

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

  if (state === 'thanks') {
    return (
      <div>
        <h2 className="text-xl font-semibold">Thank you</h2>
        <p className="mt-1 text-ink-2">{shop} will read it. See you again.</p>
      </div>
    );
  }
  if (state === 'given') {
    return (
      <div>
        <h2 className="text-xl font-semibold">You’ve already rated this visit</h2>
        <p className="mt-1 text-ink-2">Thank you. See you again.</p>
      </div>
    );
  }
  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={(e) => {
        e.preventDefault();
        void send();
      }}
    >
      <div className="flex flex-col gap-3">
        <h2 className="text-xl font-semibold">How was it?</h2>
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
      <p className="text-sm text-ink-2">Only {shop} sees this.</p>
    </form>
  );
}
