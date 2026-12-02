import { brand } from '@repo/config/brand';
import { getMe, setOwnPassword } from '@repo/db';
import { Button, Input } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { db } from '../lib/db.ts';

// Where a new owner's set-up link lands (made in Counter HQ, sent on WhatsApp). The link signs
// them in once; here they choose the password they'll use from now on.
export const Route = createFileRoute('/welcome')({
  component: Welcome,
});

function Welcome() {
  const navigate = useNavigate();
  // The link's sign-in arrives in the URL; the client picks it up as it starts.
  const session = useQuery({
    queryKey: ['welcome-session'],
    queryFn: async () => (await db.auth.getSession()).data.session,
  });
  const me = useQuery({
    queryKey: ['me'],
    enabled: Boolean(session.data),
    queryFn: () => getMe(db),
  });
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (password.length < 8) {
      setError('Use at least 8 characters.');
      return;
    }
    if (password !== again) {
      setError('The two passwords don’t match.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await setOwnPassword(db, password);
      await navigate({ to: '/home' });
    } catch {
      setBusy(false);
      setError('Couldn’t save it. Check your connection and try again.');
    }
  };

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center bg-ink px-4 text-canvas">
        <span className="font-display text-lg font-semibold">{brand.pos.name}</span>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
        {session.isPending ? <p className="text-ink-2">Opening your link…</p> : null}
        {session.isSuccess && !session.data ? (
          <div className="flex flex-col gap-3">
            <h1 className="font-display text-3xl font-semibold">This link has expired</h1>
            <p className="text-ink-2">
              Set-up links work once, for a limited time. Call {brand.support.name} on{' '}
              <a
                href={`tel:${brand.support.phone.replace(/\s/g, '')}`}
                className="num font-medium text-ink underline"
              >
                {brand.support.phone}
              </a>{' '}
              for a new one, or sign in if you have already set a password.
            </p>
            <Link to="/login" className="font-medium text-accent underline underline-offset-4">
              Sign in
            </Link>
          </div>
        ) : null}
        {session.data ? (
          <form
            noValidate
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <div>
              <h1 className="font-display text-3xl font-semibold">
                Welcome{me.data ? `, ${me.data.name.split(' ')[0] ?? ''}` : ''}
              </h1>
              <p className="mt-1 text-ink-2">
                Choose a password. You&rsquo;ll sign in with {session.data.user.email} and this
                password from now on.
              </p>
            </div>
            <Input
              label="New password"
              type="password"
              autoComplete="new-password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
              }}
            />
            <Input
              label="Type it again"
              type="password"
              autoComplete="new-password"
              value={again}
              {...(error ? { error } : {})}
              onChange={(e) => {
                setAgain(e.target.value);
              }}
            />
            <Button type="submit" variant="accent" size="lg" busy={busy}>
              Save password and continue
            </Button>
          </form>
        ) : null}
      </main>
    </div>
  );
}
