import { Button } from '@repo/ui';
import { useBillLookup } from './api.ts';
import { RatingForm } from './RatingForm.tsx';

interface Visit {
  shop: string;
  outlet: string;
  given: boolean;
}

export function FeedbackPage({ orderId }: { orderId: string }) {
  const found = useBillLookup<Visit>('feedback_for', orderId);

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 bg-canvas px-5 py-10 text-ink">
      {found.state === 'found' ? (
        <>
          <header className="border-b border-line pb-4">
            <h1 className="font-display text-2xl font-semibold">{found.data.shop}</h1>
            <p className="text-ink-2">{found.data.outlet}</p>
          </header>
          <RatingForm orderId={orderId} shop={found.data.shop} given={found.data.given} />
        </>
      ) : null}

      {found.state === 'loading' ? <p className="text-ink-2">Finding your bill…</p> : null}

      {found.state === 'missing' ? (
        <div className="flex flex-col items-start gap-4">
          <h1 className="text-xl font-semibold">We can’t find this bill</h1>
          <p className="text-ink-2">
            If you just paid, give it a minute. Bills older than two weeks can’t be rated.
          </p>
          {found.retry ? (
            <Button size="lg" onClick={found.retry}>
              Try again
            </Button>
          ) : null}
        </div>
      ) : null}
    </main>
  );
}
