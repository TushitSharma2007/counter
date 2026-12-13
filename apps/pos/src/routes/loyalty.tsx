import { brand } from '@repo/config/brand';
import { fetchLoyaltySetup, getMe, listManagedOutlets } from '@repo/db';
import { ConsoleProvider, LoyaltyConsole } from '@repo/loyalty-console';
import { Icon } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';

// Imprint inside Counter: the card and its stamps, rewards, customers and activity. The same
// console (@repo/loyalty-console) runs on the Imprint site for cafés that use another POS.
export const Route = createFileRoute('/loyalty')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: LoyaltyPage,
});

function LoyaltyPage() {
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const orgId = outlets.data?.[0]?.orgId;
  const setup = useQuery({
    queryKey: ['loyalty-setup', orgId],
    enabled: orgId !== undefined,
    queryFn: () => fetchLoyaltySetup(db, orgId ?? ''),
  });
  const slug = setup.data?.slug;

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          aria-label="My outlets"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          <span className="hidden sm:inline">My outlets</span>
        </Link>
        <span className="truncate font-display text-lg font-semibold sm:ml-2">Loyalty card</span>
        {slug && setup.data?.program ? (
          <a
            href={`${brand.stampLinkOrigin}/c/${slug}`}
            target="_blank"
            rel="noreferrer"
            className="ml-auto flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={ExternalLink} size={18} />
            Customer’s view
          </a>
        ) : null}
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-4">
        {orgId && me.data ? (
          <ConsoleProvider db={db}>
            <LoyaltyConsole
              orgId={orgId}
              outlets={(outlets.data ?? []).map((o) => ({ id: o.id, name: o.name }))}
              isOwner={me.data.role === 'owner'}
              withDesk={false}
            />
          </ConsoleProvider>
        ) : (
          <p className="text-ink-2">
            {outlets.isError || me.isError ? 'Couldn’t load the loyalty card.' : 'Loading…'}
          </p>
        )}
      </main>
    </div>
  );
}
