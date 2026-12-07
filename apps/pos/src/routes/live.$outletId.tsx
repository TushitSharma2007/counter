import { listManagedOutlets } from '@repo/db';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { ReceiptText, Store } from 'lucide-react';
import { LiveView } from '../kitchen/LiveView.tsx';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';

// An owner or manager watching an outlet's kitchen from their own phone or PC, live.
export const Route = createFileRoute('/live/$outletId')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/kitchen' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
  },
  component: OwnerLive,
});

function OwnerLive() {
  const { outletId } = Route.useParams();
  const navigate = useNavigate();
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const outlet = outlets.data?.find((o) => o.id === outletId);
  return (
    <LiveView
      outletId={outletId}
      outletName={outlet?.name ?? ''}
      actions={[
        {
          label: 'Bill here',
          icon: ReceiptText,
          onClick: () => void navigate({ to: '/bill/$outletId', params: { outletId } }),
        },
        { label: 'My outlets', icon: Store, onClick: () => void navigate({ to: '/home' }) },
      ]}
    />
  );
}
