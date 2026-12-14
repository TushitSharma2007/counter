import { signOut } from '@repo/db';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { getActor, setActor, useActor } from '../lib/actor.ts';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { InventoryPage } from './inventory.tsx';

// The central store's tablet: whoever signed in with their PIN buys (with the rates), makes
// batches, sends to outlets and counts here. Nothing is billed; Lock hands it back.
export const Route = createFileRoute('/store')({
  beforeLoad: async () => {
    if (!loadDevice()) throw redirect({ to: '/' });
    const actor = getActor();
    if (!actor) throw redirect({ to: '/pin' });
    // The store works online: an expired session must PIN in again.
    const { data } = await db.auth.getSession();
    if (!data.session) {
      setActor(undefined);
      throw redirect({ to: '/pin' });
    }
  },
  component: StoreTablet,
});

function StoreTablet() {
  const actor = useActor();
  const navigate = useNavigate();
  if (!actor) return null;
  const lock = async () => {
    setActor(undefined);
    await signOut(db);
    await navigate({ to: '/pin' });
  };
  return <InventoryPage store={{ staffName: actor.name, onLock: () => void lock() }} />;
}
