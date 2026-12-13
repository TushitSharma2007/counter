import { brand } from '@repo/config/brand';
import { setOwnPassword, verifySetupLink } from '@repo/db';
import { Button, Input } from '@repo/ui';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { merchantDb } from '../merchant/db.ts';
import { Shell } from '../merchant/Shell.tsx';

// Where a loyalty-only café owner's set-up link lands (made in Counter HQ, sent on WhatsApp).
// The one-time code is used only when they press Continue (link previews must not spend it);
// then they choose the password they'll sign in to the console with.
export const Route = createFileRoute('/merchant/welcome')({
  validateSearch: (
    search: Record<string, unknown>,
  ): { token?: string; type?: 'invite' | 'magiclink' } => ({
    ...(typeof search.token === 'string' ? { token: search.token } : {}),
    ...(search.type === 'invite' || search.type === 'magiclink' ? { type: search.type } : {}),
  }),
  component: Welcome,
});

function Welcome() {
  const { token, type } = Route.useSearch();
  const navigate = useNavigate();
  const [opening, setOpening] = useState(false);
  const [failed, setFailed] = useState<string>();
  const [email, setEmail] = useState<string | null>();

  useEffect(() => {
    if (token) return;
    void merchantDb.auth.getSession().then(({ data }) => {
      setEmail(data.session ? (data.session.user.email ?? '') : null);
    });
  }, [token]);

  if (token && !failed) {
    return (
      <Shell narrow>
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-2xl font-semibold">Welcome to {brand.loyalty.name}</h1>
          <p className="text-ink-2">
            Your loyalty card is set up. Continue to choose the password you&rsquo;ll sign in with.
          </p>
          <Button
            variant="accent"
            size="lg"
            busy={opening}
            className="mt-2"
            onClick={() => {
              setOpening(true);
              void verifySetupLink(merchantDb, token, type ?? 'invite').then((result) => {
                if (!result.ok) {
                  setOpening(false);
                  setFailed(result.reason);
                  return;
                }
                void navigate({ to: '/merchant/welcome', search: {}, replace: true });
              });
            }}
          >
            Continue
          </Button>
        </div>
      </Shell>
    );
  }

  if (failed || email === null) {
    return (
      <Shell narrow>
        <div className="flex flex-col gap-3">
          <h1 className="font-display text-2xl font-semibold">This link has expired</h1>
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
          <Link to="/merchant" className="font-medium text-accent underline underline-offset-4">
            Sign in
          </Link>
        </div>
      </Shell>
    );
  }

  if (email === undefined) {
    return (
      <Shell narrow>
        <p className="text-ink-2">Opening your link…</p>
      </Shell>
    );
  }
  return <ChoosePassword email={email} />;
}

function ChoosePassword({ email }: { email: string }) {
  const navigate = useNavigate();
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
      await setOwnPassword(merchantDb, password);
      await navigate({ to: '/merchant' });
    } catch {
      setBusy(false);
      setError('Couldn’t save it. Check your connection and try again.');
    }
  };

  return (
    <Shell narrow>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <h1 className="font-display text-2xl font-semibold">Choose a password</h1>
          <p className="mt-1 text-ink-2">
            You&rsquo;ll sign in with {email} and this password from now on.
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
