import type { BillingContext, StoredBill } from '@repo/db';
import { Button, Dialog, DialogContent, formatINR, Icon, PriceTag } from '@repo/ui';
import { MessageCircle, Printer } from 'lucide-react';
import { savedPaperWidth, usePrint } from './print.ts';
import { Receipt } from './Receipt.tsx';
import { whatsAppLink } from './share.ts';

/** After a split: every person's bill, to print or share one by one or all together. */
export function SplitPaidSheet({
  bills,
  context,
  onNext,
}: {
  bills: StoredBill[] | undefined;
  context: BillingContext;
  onNext: () => void;
}) {
  const { print, portal } = usePrint();
  const printBills = (list: StoredBill[]) => {
    const width = savedPaperWidth();
    print(
      list.map((b, i) => (
        // A page each, so a printer with a cutter cuts between them.
        <div key={b.id} style={i < list.length - 1 ? { breakAfter: 'page' } : {}}>
          <Receipt bill={b.payload} context={context} width={width} />
        </div>
      )),
      width,
    );
  };
  const total = bills?.reduce((sum, b) => sum + b.payload.totals.totalPaise, 0) ?? 0;

  return (
    <Dialog
      open={bills !== undefined}
      onOpenChange={(open) => {
        if (!open) onNext();
      }}
    >
      {bills ? (
        <DialogContent
          title={`${String(bills.length)} bills paid`}
          description={`${formatINR(total)} in all`}
          size="lg"
          footer={
            <>
              <Button
                size="lg"
                onClick={() => {
                  printBills(bills);
                }}
              >
                <Icon icon={Printer} size={18} />
                Print all
              </Button>
              <Button variant="accent" size="lg" className="sm:min-w-56" onClick={onNext} autoFocus>
                New bill
              </Button>
            </>
          }
        >
          <ul>
            {bills.map((b, i) => (
              <li
                key={b.id}
                className="flex items-center gap-3 border-b border-line py-2 last:border-0"
              >
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">Person {i + 1}</p>
                  <p className="num truncate text-sm text-ink-2">{b.payload.billNumber}</p>
                </div>
                <PriceTag paise={b.payload.totals.totalPaise} />
                <Button
                  aria-label={`Print person ${String(i + 1)}’s bill`}
                  className="w-tap px-0"
                  onClick={() => {
                    printBills([b]);
                  }}
                >
                  <Icon icon={Printer} size={18} />
                </Button>
                <Button asChild className="w-tap px-0">
                  <a
                    href={whatsAppLink(b.payload, context)}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Send person ${String(i + 1)}’s bill on WhatsApp`}
                  >
                    <Icon icon={MessageCircle} size={18} />
                  </a>
                </Button>
              </li>
            ))}
          </ul>
          {portal}
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
