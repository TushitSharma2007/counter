import { createFileRoute, redirect } from '@tanstack/react-router';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { InventoryPage } from './inventory.tsx';

// The central store on its own page for owners and managers: Preparation first, then stock,
// orders, opening and closing, purchases and history, all for the store only.
export const Route = createFileRoute('/central-store')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: () => <InventoryPage central />,
});
