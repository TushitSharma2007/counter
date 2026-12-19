import { isSignedIn } from '@repo/db';
import { createFileRoute, redirect } from '@tanstack/react-router';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { InventoryPage } from './inventory.tsx';

// Recipes in one place: find an item, see each size's materials, cost and food cost, and edit.
export const Route = createFileRoute('/recipes')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    if (!(await isSignedIn(db))) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: () => <InventoryPage recipesOnly />,
});
