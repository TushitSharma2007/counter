import { brand } from '@repo/config/brand';
import { getMe, setOwnPassword, verifySetupLink } from '@repo/db';
import { Button, Input } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { db } from '../lib/db.ts';

// Where a new owner's set-up link lands (made in Counter HQ, sent on WhatsApp). The link carries
// a one-time code, used only when they press Continue: WhatsApp and email previews open links by
// themselves, and must not spend it. Then they choose the password they'll use from now on.
export const Route = createFileRoute('/welcome')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string; type?: 'invite' | 'magiclink' } => ({
    ...(typeof search.token === 'string' ? { token: search.token } : {}),
    ...(search.type === 'invite' || search.type === 'magiclink' ? { type: search.type } : {}),
  }),
  component: Welcome,
});

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center bg-ink px-4 text-canvas">
        <span className="font-display text-lg font-semibold">{brand.pos.name}</span>
      </header>
      <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
        {children}
      </main>
    </div>
  );
}

function Welcome() {
  const { token, type } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState<string>();

  // Without a code: an older link whose sign-in arrived in the address, or a returning visit.
  const session = useQuery({
    queryKey: ['welcome-session'],
    enabled: !token,
    queryFn: async () => (await db.auth.getSession()).data.session,
  });

  if (token && !failed) {
    return (
      <Shell>
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-3xl font-semibold">Welcome to {brand.pos.name}</h1>
          <p className="text-ink-2">
            Your café is set up. Continue to choose the password you&rsquo;ll sign in with.
          </p>
          <Button
            variant="accent"
            size="lg"
            busy={opening}
            className="mt-2"
            onClick={() => {
              setOpening(true);
              void verifySetupLink(db, token, type ?? 'invite').then((result) => {
                if (!result.ok) {
                  setOpening(false);
                  setFailed(result.reason);
                  return;
                }
                void queryClient.invalidateQueries({ queryKey: ['me'] });
                void queryClient.invalidateQueries({ queryKey: ['welcome-session'] });
                // The code is spent: take it out of the address so a refresh doesn't retry it.
                void navigate({ to: '/welcome', search: {}, replace: true });
              });
            }}
          >
            Continue
          </Button>
        </div>
      </Shell>
    );
  }

  if (failed || (session.isSuccess && !session.data)) {
    return (
      <Shell>
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-3xl font-semibold">This link has expired</h1>
          <p className="text-ink-2">
            {failed ?? 'Set-up links work once, for a limited time.'} Call {brand.support.name} on{' '}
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
      </Shell>
    );
  }

  if (!session.data) {
    return (
      <Shell>
        <p className="text-ink-2">Opening your link…</p>
      </Shell>
    );
  }
  return <ChoosePassword email={session.data.user.email ?? ''} />;
}

function ChoosePassword({ email }: { email: string }) {
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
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
    } catch (e) {
      setBusy(false);
      setError(passwordError(e));
    }
  };

  return (
    <Shell>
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
            Choose a password. You&rsquo;ll sign in with {email} and this password from now on.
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
    </Shell>
  );
}

/** Supabase's reason, in plain words; only a real network failure says "check your connection". */
function passwordError(e: unknown): string {
  const err = (e ?? {}) as { code?: unknown; message?: unknown };
  const code = typeof err.code === 'string' ? err.code : '';
  const message = typeof err.message === 'string' ? err.message : '';
  if (code === 'same_password' || /different from the old/i.test(message)) {
    return 'That is already your password. Choose a different one.';
  }
  if (code === 'weak_password' || /weak|too short|at least/i.test(message)) {
    return 'That password is too easy to guess. Use a longer one with letters and numbers.';
  }
  if (code === 'session_not_found' || code === 'bad_jwt' || /session|jwt|expired/i.test(message)) {
    return 'This link has run out. Ask for a new sign-in link.';
  }
  if (code === 'reauthentication_needed' || /reauthenticat/i.test(message)) {
    return 'Sign in again to change your password.';
  }
  if (message && !/fetch|network/i.test(message)) return `Couldn’t save it: ${message}`;
  return 'Couldn’t save it. Check your connection and try again.';
}
