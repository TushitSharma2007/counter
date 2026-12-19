import type { BillingContext, StoredBill } from '@repo/db';
import { CHANNEL_LABEL } from '@repo/pos-core';
import { Button, Dialog, DialogContent, formatINR, Icon, Segmented, Switch } from '@repo/ui';
import { MessageCircle, Printer } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { PaidStamp } from '../loyalty/PaidStamp.tsx';
import {
  printOnPaid,
  savedPaperWidth,
  savePaperWidth,
  savePrintOnPaid,
  usePrint,
  type PaperWidth,
} from './print.ts';
import { Receipt } from './Receipt.tsx';
import { whatsAppLink } from './share.ts';

/** Seconds the Bill paid screen stays when there is no change to hand back. */
const CLOSE_AFTER = 6;

/**
 * After payment: change to give, print, share, next customer. With no change to hand back it
 * closes by itself after a few seconds (any tap on it keeps it open), and this device can print
 * every bill as soon as it is paid, so a plain bill needs no tap here at all.
 */
export function PaidSheet({
  bill,
  context,
  onNext,
}: {
  bill: StoredBill | undefined;
  context: BillingContext;
  onNext: () => void;
}) {
  const [width, setWidth] = useState<PaperWidth>(savedPaperWidth);
  const { print, portal, busy } = usePrint();
  const payload = bill?.payload;
  const payment = payload?.payments[0];
  const change = payment?.tenderedPaise ? payment.tenderedPaise - payment.amountPaise : 0;
  const [autoPrint, setAutoPrint] = useState(printOnPaid);
  const printed = useRef<string>(undefined);
  const billId = payload?.id;
  // The countdown belongs to one bill: a new bill starts it again.
  const [timer, setTimer] = useState<{ id?: string; left: number; kept: boolean }>({
    left: CLOSE_AFTER,
    kept: false,
  });
  const fresh = timer.id !== billId;
  const left = fresh ? CLOSE_AFTER : timer.left;
  const kept = fresh ? false : timer.kept;

  // A new bill: print it if this device prints every bill.
  useEffect(() => {
    if (payload && autoPrint && printed.current !== payload.id) {
      printed.current = payload.id;
      print(<Receipt bill={payload} context={context} width={width} />, width);
    }
    // Only when the bill changes: the switch and paper width apply from the next bill.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [billId]);

  const counting = billId !== undefined && change <= 0 && !kept;
  useEffect(() => {
    if (!counting) return;
    const id = window.setInterval(() => {
      setTimer((t) =>
        t.id === billId
          ? { ...t, left: Math.max(0, t.left - 1) }
          : { id: billId, left: CLOSE_AFTER - 1, kept: false },
      );
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, [counting, billId]);
  useEffect(() => {
    // Never while a slip is still going to the printer.
    if (counting && left === 0 && !busy) onNext();
  }, [counting, left, busy, onNext]);

  return (
    <Dialog
      open={bill !== undefined}
      onOpenChange={(open) => {
        if (!open) onNext();
      }}
    >
      {payload ? (
        <DialogContent
          title={payload.channel ? `${CHANNEL_LABEL[payload.channel]} order saved` : 'Bill paid'}
          description={payload.billNumber}
          size="lg"
          footer={
            <Button
              variant="accent"
              size="lg"
              className="w-full text-lg sm:w-auto sm:min-w-56"
              onClick={onNext}
              autoFocus
              aria-label="New bill"
            >
              New bill
              {counting ? <span className="num font-normal opacity-70">({left})</span> : null}
            </Button>
          }
        >
          <div
            className="grid gap-5 sm:grid-cols-[1fr_auto]"
            onPointerDownCapture={() => {
              setTimer({ id: billId, left, kept: true });
            }}
          >
            <div className="flex flex-col gap-4">
              <dl className="flex flex-col">
                <div className="flex items-baseline justify-between border-b border-line py-2">
                  <dt className="text-ink-2">Total</dt>
                  <dd className="num font-display text-2xl font-semibold">
                    {formatINR(payload.totals.totalPaise)}
                  </dd>
                </div>
                {change > 0 ? (
                  <div className="flex items-baseline justify-between py-2">
                    <dt className="text-ink-2">Change to return</dt>
                    <dd className="num font-display text-2xl font-semibold text-success">
                      {formatINR(change)}
                    </dd>
                  </div>
                ) : null}
              </dl>
              {payload.customerPhone && !payload.channel ? (
                <PaidStamp orderId={payload.id} outletId={payload.outletId} />
              ) : null}
              <Segmented
                label="Paper width"
                value={String(width)}
                options={[
                  { value: '58', label: '58 mm' },
                  { value: '80', label: '80 mm' },
                ]}
                onChange={(v) => {
                  const next: PaperWidth = v === '58' ? 58 : 80;
                  setWidth(next);
                  savePaperWidth(next);
                }}
              />
              <Switch
                checked={autoPrint}
                onChange={(on) => {
                  setAutoPrint(on);
                  savePrintOnPaid(on);
                }}
                label="Print every bill when paid"
                text="Print every bill when paid"
              />
              <div className="grid grid-cols-2 gap-2">
                <Button
                  size="lg"
                  onClick={() => {
                    print(<Receipt bill={payload} context={context} width={width} />, width);
                  }}
                >
                  <Icon icon={Printer} size={18} />
                  Print
                </Button>
                {payload.channel ? null : (
                  <Button size="lg" asChild>
                    <a href={whatsAppLink(payload, context)} target="_blank" rel="noreferrer">
                      <Icon icon={MessageCircle} size={18} />
                      WhatsApp
                    </a>
                  </Button>
                )}
              </div>
            </div>
            <div className="hidden max-h-[60vh] overflow-y-auto rounded-md border border-line bg-sunken p-3 sm:block">
              <div className="origin-top scale-90 shadow-float">
                <Receipt bill={payload} context={context} width={width} />
              </div>
            </div>
          </div>
          {portal}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
