import {
  fetchBusinessDetails,
  getMe,
  listManagedOutlets,
  signInWithPassword,
  signOut,
} from '@repo/db';
import { ConsoleProvider, LoyaltyConsole } from '@repo/loyalty-console';
import { Button, Input, Toaster } from '@repo/ui';
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { useState } from 'react';
import { merchantDb } from '../merchant/db.ts';
import { Shell } from '../merchant/Shell.tsx';

// The Imprint merchant console (CLAUDE.md §6.6) for cafés that bill on another POS, or none:
// stamps waiting and reward codes at the counter, the card and its stamps and QR screens,
// rewards, customers and activity. The same screens Counter shows under Loyalty card.
export const Route = createFileRoute('/merchant/')({ component: MerchantPage });

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 15_000, refetchOnWindowFocus: true } },
});

function MerchantPage() {
  return (
    <QueryClientProvider client={queryClient}>
      <ConsoleProvider db={merchantDb}>
        <Console />
        <Toaster />
      </ConsoleProvider>
    </QueryClientProvider>
  );
}

function Console() {
  const client = useQueryClient();
  const me = useQuery({
    queryKey: ['merchant-me'],
    queryFn: async () => (await getMe(merchantDb)) ?? null,
  });
  const outlets = useQuery({
    queryKey: ['merchant-outlets'],
    enabled: Boolean(me.data),
    queryFn: () => listManagedOutlets(merchantDb),
  });
  const orgId = outlets.data?.[0]?.orgId;
  const business = useQuery({
    queryKey: ['merchant-business', orgId],
    enabled: orgId !== undefined,
    queryFn: () => fetchBusinessDetails(merchantDb, orgId ?? ''),
  });

  if (me.isPending) {
    return (
      <Shell narrow>
        <p className="text-ink-2">Loading…</p>
      </Shell>
    );
  }
  if (!me.data) {
    return (
      <SignIn
        onIn={() => {
          void client.invalidateQueries();
        }}
      />
    );
  }

  const leave = (
    <button
      type="button"
      className="flex h-11 items-center rounded-md px-3 text-sm font-medium text-canvas active:bg-canvas/10"
      onClick={() => {
        void signOut(merchantDb).then(() => {
          client.clear();
          void client.invalidateQueries();
        });
      }}
    >
      Sign out
    </button>
  );

  return (
    <Shell {...(business.data ? { business: business.data.name } : {})} end={leave}>
      {orgId ? (
        <LoyaltyConsole
          orgId={orgId}
          outlets={(outlets.data ?? []).map((o) => ({ id: o.id, name: o.name }))}
          isOwner={me.data.role === 'owner'}
          withDesk
        />
      ) : (
        <p className="text-ink-2">
          {outlets.isPending ? 'Loading…' : 'No outlets yet. Ask Counter support to add one.'}
        </p>
      )}
    </Shell>
  );
}

function SignIn({ onIn }: { onIn: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  return (
    <Shell narrow>
      <form
        className="flex flex-col gap-5"
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setError(undefined);
          void signInWithPassword(merchantDb, email.trim(), password).then(async (r) => {
            setBusy(false);
            if (!r.ok) {
              setError(r.message);
              return;
            }
            // Counter staff with a PIN have no console; only owners and managers.
            if (!(await getMe(merchantDb))) {
              await signOut(merchantDb);
              setError('Only owners and managers use the loyalty console.');
              return;
            }
            onIn();
          });
        }}
      >
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">Sign in</h1>
          <p className="text-ink-2">The loyalty console, for owners and managers.</p>
        </div>
        <Input
          label="Email"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
          }}
        />
        <Input
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          {...(error ? { error } : {})}
          onChange={(e) => {
            setPassword(e.target.value);
          }}
        />
        <Button type="submit" variant="accent" size="lg" busy={busy} disabled={!email || !password}>
          Sign in
        </Button>
      </form>
    </Shell>
  );
}
