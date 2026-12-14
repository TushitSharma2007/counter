import type { DeviceAuth, Dispatch } from '@repo/db';
import { Button, Dialog, Icon, Sheet, SheetContent } from '@repo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { AcceptDispatchBody } from '../inventory/AcceptDispatch.tsx';
import { ago } from '../lib/time.ts';
import { formatQty } from '../lib/units.ts';
import { counterStockKey, useCounterStock } from './stock-in.ts';

/**
 * Stock from the central store at the counter: dispatches on the way (accept what came), and
 * what is running low (less than 30% left of what the store last sent).
 */
export function StockInSheet({
  open,
  outletId,
  device,
  byName,
  onClose,
}: {
  open: boolean;
  outletId: string;
  device: DeviceAuth;
  byName: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const stock = useCounterStock(outletId, device);
  const incoming = stock.data?.incoming ?? [];
  const low = stock.data?.runningLow ?? [];
  const [accepting, setAccepting] = useState<Dispatch>();

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Stock in"
        description="What the central store sent. Check it when it comes, and accept it."
      >
        <div className="flex flex-col gap-6">
          <section aria-label="On the way">
            <h3 className="font-semibold">On the way</h3>
            {incoming.length === 0 ? (
              <p className="py-3 text-ink-2">Nothing on the way from the store.</p>
            ) : (
              <ul>
                {incoming.map((d) => (
                  <li
                    key={d.id}
                    aria-label={`Order ${String(d.number)}`}
                    className="flex flex-wrap items-center gap-3 border-b border-line py-3 last:border-0"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="font-medium">
                        Order {d.number}{' '}
                        <span className="text-sm font-normal text-ink-2">sent {ago(d.sentAt)}</span>
                      </p>
                      <p className="num text-sm text-ink-2">
                        {d.lines.map((l) => `${l.name} ${formatQty(l.qty, l.unit)}`).join(' · ')}
                      </p>
                    </div>
                    <Button
                      variant="accent"
                      size="lg"
                      onClick={() => {
                        setAccepting(d);
                      }}
                    >
                      Check and accept
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {low.length > 0 ? (
            <section aria-label="Running low" className="rounded-md bg-warning-soft p-4">
              <h3 className="flex items-center gap-2 font-semibold">
                <Icon icon={TriangleAlert} size={18} className="text-warning" />
                Running low
              </h3>
              <p className="mt-1 text-sm text-ink-2">
                Less than 30% left of what the store last sent. Order more.
              </p>
              <ul className="mt-2">
                {low.map((r) => (
                  <li key={r.materialId} className="num py-1">
                    <span className="font-medium">{r.name}</span>
                    {` ${formatQty(Math.max(r.leftQty, 0), r.unit)} left of ${formatQty(r.sentQty, r.unit)} sent`}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </SheetContent>
      <Dialog
        open={accepting !== undefined}
        onOpenChange={(next) => {
          if (!next) setAccepting(undefined);
        }}
      >
        {accepting ? (
          <AcceptDispatchBody
            key={accepting.id}
            dispatch={accepting}
            from="the central store"
            byName={byName}
            device={device}
            onDone={() => {
              setAccepting(undefined);
              void queryClient.invalidateQueries({ queryKey: counterStockKey(outletId) });
            }}
          />
        ) : null}
      </Dialog>
    </Sheet>
  );
}
