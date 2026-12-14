import { ensurePersonalDevice, getMe, listManagedOutlets } from '@repo/db';
import { Button } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { Store } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { BillingScreen } from '../billing/BillingScreen.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import {
  cachedPersonalDevice,
  cachePersonalDevice,
  installId,
  installLabel,
  personalDrawerOn,
  savePersonalDrawer,
  rememberOutlet,
} from '../lib/personal.ts';

// An owner or manager billing from their own phone at the outlet they're at. The phone gets its
// own counter code there the first time, so its bill numbers never clash with the counter tablet.
export const Route = createFileRoute('/bill/$outletId')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: PersonalBilling,
});

function PersonalBilling() {
  const { outletId } = Route.useParams();
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const outlet = outlets.data?.find((o) => o.id === outletId);

  const device = useQuery({
    queryKey: ['personal-device', outletId],
    enabled: me.data !== undefined,
    queryFn: async () => {
      const install = installId();
      try {
        const fresh = await ensurePersonalDevice(
          db,
          outletId,
          installLabel(me.data?.name ?? 'Owner'),
          install,
        );
        cachePersonalDevice({
          ...fresh,
          ...(outlet ? { outletName: outlet.name } : {}),
          ...(install ? { installId: install } : {}),
        });
        return fresh;
      } catch (error) {
        // Can't reach the server: billing still opens on the code this install had before.
        const before = cachedPersonalDevice(outletId);
        if (before && !navigator.onLine) return before;
        throw error;
      }
    },
    // Offline: billing still opens at an outlet this phone has used before.
    // A code cached before every install had its own may be in use elsewhere: only when offline.
    initialData: () => {
      const cached = cachedPersonalDevice(outletId);
      return cached && (cached.installId === installId() || !navigator.onLine) ? cached : undefined;
    },
    initialDataUpdatedAt: 0,
    retry: false,
  });

  useEffect(() => {
    if (device.data) rememberOutlet(outletId);
  }, [device.data, outletId]);

  const back = () => void navigate({ to: '/home' });

  if (device.isError && !device.data) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-4">
        <h1 className="text-xl font-semibold">Can&rsquo;t bill here from this phone</h1>
        <p className="text-ink-2">
          Either you&rsquo;re not set up at this outlet, or this phone hasn&rsquo;t billed here
          before and is offline. Connect to the internet once and try again.
        </p>
        <Button variant="accent" size="lg" onClick={back}>
          Back to my outlets
        </Button>
      </main>
    );
  }

  if (!device.data || !me.data) {
    return (
      <p className="grid min-h-dvh place-items-center text-ink-2">
        Opening {outlet?.name ?? 'the outlet'}…
      </p>
    );
  }

  const signedIn = me.data;
  return (
    <PersonalCounter
      deviceId={device.data.deviceId}
      render={(drawer) => (
        <BillingScreen
          outletId={outletId}
          outletName={outlet?.name ?? cachedPersonalDevice(outletId)?.outletName ?? ''}
          device={{ id: device.data.deviceId, code: device.data.code }}
          billedBy={{ membershipId: signedIn.membershipId, name: signedIn.name }}
          approvers={[]}
          selfApprover={{ membershipId: signedIn.membershipId, name: signedIn.name }}
          staff={{ id: signedIn.userId, name: signedIn.name, role: signedIn.role }}
          endAction={{ label: 'Outlets', icon: Store, onClick: back }}
          onOpenLive={() => void navigate({ to: '/live/$outletId', params: { outletId } })}
          keepsDrawer={drawer.on}
          personalDrawer={drawer}
        />
      )}
    />
  );
}

/** This device's cash drawer switch, remembered on the device (see personalDrawerOn). */
function PersonalCounter({
  deviceId,
  render,
}: {
  deviceId: string;
  render: (drawer: { on: boolean; onChange: (on: boolean) => void }) => ReactNode;
}) {
  const [on, setOn] = useState(() => personalDrawerOn(deviceId));
  return render({
    on,
    onChange: (next) => {
      savePersonalDrawer(deviceId, next);
      setOn(next);
    },
  });
}
