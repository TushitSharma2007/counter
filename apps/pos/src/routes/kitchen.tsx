import { signOut } from '@repo/db';
import { StatusPill } from '@repo/ui';
import { createFileRoute, redirect, useNavigate } from '@tanstack/react-router';
import { Lock, ReceiptText } from 'lucide-react';
import { savedPaperWidth, usePrint } from '../billing/print.ts';
import { KotSlip } from '../kitchen/KotSlip.tsx';
import { LiveView } from '../kitchen/LiveView.tsx';
import { getActor, setActor, useActor } from '../lib/actor.ts';
import { db } from '../lib/db.ts';
import { loadCachedRoster, loadDevice } from '../lib/device.ts';

// The live kitchen view on a shared tablet: where kitchen staff land after their PIN, and where
// cashiers look from the counter (Live in the top bar).
export const Route = createFileRoute('/kitchen')({
  beforeLoad: async () => {
    if (!loadDevice()) throw redirect({ to: '/' });
    const actor = getActor();
    if (!actor) throw redirect({ to: '/pin' });
    if (actor.mode === 'online') {
      const { data } = await db.auth.getSession();
      if (!data.session) {
        setActor(undefined);
        throw redirect({ to: '/pin' });
      }
    }
  },
  component: Kitchen,
});

function Kitchen() {
  const actor = useActor();
  const navigate = useNavigate();
  const device = loadDevice();
  const roster = loadCachedRoster();
  const { print, portal } = usePrint();
  if (!actor || !device) return null;

  const lock = async () => {
    setActor(undefined);
    await signOut(db);
    await navigate({ to: '/pin' });
  };
  const outletName = roster?.outlet.name ?? '';

  return (
    <>
      <LiveView
        outletId={roster?.outlet.id ?? device.outletId}
        outletName={outletName}
        device={{ deviceId: device.deviceId, secret: device.secret }}
        actions={[
          ...(actor.role === 'kitchen'
            ? []
            : [
                {
                  label: 'Billing',
                  icon: ReceiptText,
                  onClick: () => void navigate({ to: '/counter' }),
                },
              ]),
          { label: 'Lock', icon: Lock, onClick: () => void lock() },
        ]}
        onPrint={({ kot, order }) => {
          const width = savedPaperWidth();
          print(
            <KotSlip kot={kot} order={order} outletName={outletName} width={width} />,
            width,
          );
        }}
        banner={
          actor.mode === 'offline' ? (
            <p className="flex shrink-0 items-center gap-2 bg-warning-soft px-4 py-1.5 text-sm text-warning">
              <StatusPill tone="warning" className="!h-6">
                Offline sign-in
              </StatusPill>
              {actor.name} · tickets refresh every few seconds while the internet is up.
            </p>
          ) : null
        }
      />
      {portal}
    </>
  );
}
