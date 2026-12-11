import { CHANNEL_LABEL, type Cart } from '@repo/pos-core';
import { Button, Dialog, DialogContent, formatINR, Input } from '@repo/ui';
import { useQuery } from '@tanstack/react-query';
import { outbox } from './sync.ts';

/**
 * Saves a Zomato or Swiggy order as a bill. Nothing is taken at the counter: the customer paid the
 * platform, so all that's left is their order ID and a look at the total.
 */
export function OnlineOrderDialog({
  open,
  cart,
  totalPaise,
  deviceId,
  onOrderId,
  onClose,
  onSave,
}: {
  open: boolean;
  cart: Cart;
  totalPaise: number;
  deviceId: string;
  onOrderId: (value: string) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const platform = cart.channel;
  const id = cart.channelOrderId ?? '';
  const recent = useQuery({
    queryKey: ['platform-orders', deviceId],
    enabled: open,
    staleTime: 0,
    queryFn: () => outbox.recent(deviceId, 200),
  });
  const twin = recent.data?.find(
    (b) =>
      !b.void &&
      b.id !== cart.orderId &&
      b.payload.channel === platform &&
      b.payload.channelOrderId === id,
  );
  const name = platform ? CHANNEL_LABEL[platform] : '';
  const ok = id !== '' && totalPaise > 0;

  return (
    <Dialog
      open={open && platform !== undefined}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        title={`${name} order`}
        description={`${name} has the customer’s money and pays it to you later.`}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              Back
            </Button>
            <Button variant="accent" size="lg" disabled={!ok} onClick={onSave}>
              Save bill
            </Button>
          </>
        }
      >
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (ok) onSave();
          }}
        >
          <Input
            label={`${name} order ID`}
            placeholder="As on their screen"
            inputMode="numeric"
            value={id}
            autoFocus={id === ''}
            maxLength={40}
            {...(twin
              ? {
                  error: `Already billed as ${twin.payload.billNumber}. Save again only if it’s a new order.`,
                }
              : {})}
            onChange={(e) => {
              onOrderId(e.target.value);
            }}
          />
          <div className="flex items-baseline justify-between border-t border-line pt-3">
            <span className="text-ink-2">Total, before their GST</span>
            <span className="num font-display text-2xl font-semibold">{formatINR(totalPaise)}</span>
          </div>
          <p className="text-sm text-ink-2">
            Check it against {name}. If you gave an offer on this order, go back and take it off
            with Discount.
          </p>
        </form>
      </DialogContent>
    </Dialog>
  );
}
