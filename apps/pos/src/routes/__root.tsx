import { Toaster } from '@repo/ui';
import type { QueryClient } from '@tanstack/react-query';
import { createRootRouteWithContext, Outlet, useRouterState } from '@tanstack/react-router';
import { OWNER_PATHS } from '../components/owner-nav.ts';
import { OwnerShell } from '../components/OwnerShell.tsx';
import { loadDevice } from '../lib/device.ts';
import { useWakeLock } from '../lib/wake-lock.ts';

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  component: Root,
});

function Root() {
  useWakeLock();
  const path = useRouterState({ select: (s) => s.location.pathname });
  // The back-office menu only on an owner's or manager's own device, never a shared counter.
  const owner = OWNER_PATHS.includes(path.replace(/\/$/, '')) && !loadDevice();
  return (
    <>
      {owner ? (
        <OwnerShell>
          <Outlet />
        </OwnerShell>
      ) : (
        <Outlet />
      )}
      <Toaster />
    </>
  );
}
