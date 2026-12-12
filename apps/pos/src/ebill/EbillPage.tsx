import type { OrderPayload } from '@repo/pos-core';
import { Button, Icon } from '@repo/ui';
import { Download } from 'lucide-react';
import { Receipt } from '../billing/Receipt.tsx';
import type { ShopContext } from '../billing/share.ts';
import { useBillLookup } from '../feedback/api.ts';
import { RatingForm } from '../feedback/RatingForm.tsx';

/** What ebill_for returns: the printed bill, less the customer's name and number. */
interface Ebill {
  shop: string;
  gstin: string | null;
  outlet: string;
  address: string | null;
  city: string | null;
  void: boolean;
  voidReason: string | null;
  canRate: boolean;
  rated: boolean;
  bill: Pick<
    OrderPayload,
    | 'id'
    | 'billNumber'
    | 'businessDate'
    | 'createdAt'
    | 'orderType'
    | 'table'
    | 'channel'
    | 'channelOrderId'
    | 'tax'
    | 'totals'
    | 'billDiscount'
    | 'lines'
    | 'payments'
  > & { billedByName: string };
}

function toPayload({ billedByName, ...bill }: Ebill['bill']): OrderPayload {
  return {
    ...bill,
    // Not on the page, and not needed to show the bill.
    deviceId: '',
    outletId: '',
    financialYear: '',
    billSeq: 0,
    customerPhone: null,
    billedBy: { membershipId: null, name: billedByName },
  };
}

export function EbillPage({ orderId }: { orderId: string }) {
  const found = useBillLookup<Ebill>('ebill_for', orderId);

  if (found.state === 'loading') {
    return (
      <main className="mx-auto min-h-dvh w-full max-w-md bg-canvas px-5 py-10 text-ink">
        <p className="text-ink-2">Finding your bill…</p>
      </main>
    );
  }
  if (found.state === 'missing') {
    return (
      <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col items-start gap-4 bg-canvas px-5 py-10 text-ink">
        <h1 className="text-xl font-semibold">We can’t find this bill</h1>
        <p className="text-ink-2">
          If you just paid, give it a minute. Bills older than 90 days aren’t kept here: ask the
          café for a copy.
        </p>
        {found.retry ? (
          <Button size="lg" onClick={found.retry}>
            Try again
          </Button>
        ) : null}
      </main>
    );
  }

  const e = found.data;
  const shop: ShopContext = {
    org: { name: e.shop, gstin: e.gstin },
    // The rating form is on this page, so the slip needs no QR for it.
    outlet: { name: e.outlet, address: e.address, city: e.city, feedbackEnabled: false },
  };

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col gap-6 bg-canvas px-5 py-8 text-ink print:block print:max-w-none print:bg-white print:p-0">
      <header className="border-b border-line pb-4 print:hidden">
        <h1 className="font-display text-2xl font-semibold">{e.shop}</h1>
        <p className="text-ink-2">{e.outlet}</p>
      </header>

      <div className="self-center shadow-float print:shadow-none">
        <Receipt
          bill={toPayload(e.bill)}
          context={shop}
          {...(e.void ? { voided: { reason: e.voidReason ?? '' } } : {})}
        />
      </div>
      <Button
        size="lg"
        className="self-center print:hidden"
        onClick={() => {
          window.print();
        }}
      >
        <Icon icon={Download} size={18} />
        Save as PDF
      </Button>

      {e.canRate || e.rated ? (
        <section className="border-t border-line pt-6 print:hidden">
          <RatingForm orderId={orderId} shop={e.shop} given={e.rated} />
        </section>
      ) : null}
    </main>
  );
}
