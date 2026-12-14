import { Button, Icon, Segmented, Sheet, SheetContent, Switch, toast } from '@repo/ui';
import { MonitorSmartphone } from 'lucide-react';
import { useState } from 'react';
import { openCustomerScreen } from '../customer/screen.ts';
import { StampQrSetup } from '../loyalty/StampQrSetup.tsx';
import { savedPaperWidth, savePaperWidth } from './print.ts';

/** What's set on this device alone: the customer's screen, the stamp QR and the paper. */
export function CounterSheet({
  open,
  deviceCode,
  outletId,
  staffName,
  drawer,
  onClose,
}: {
  open: boolean;
  deviceCode: string;
  outletId: string;
  staffName: string;
  /** A personal device: whether it keeps a cash drawer. */
  drawer?: { on: boolean; onChange: (on: boolean) => void };
  onClose: () => void;
}) {
  const [width, setWidth] = useState(savedPaperWidth);
  const openScreen = () => {
    if (openCustomerScreen()) onClose();
    else {
      toast({
        title: 'The browser blocked the window',
        description: 'Allow pop-ups for Counter, then try again.',
        tone: 'danger',
      });
    }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title={`This counter (${deviceCode})`}
        description={`${staffName} is signed in. These settings stay on this device.`}
      >
        <div className="flex flex-col gap-6">
          <section className="flex flex-col items-start gap-2">
            <h3 className="font-semibold">Customer screen</h3>
            <p className="text-sm text-ink-2">
              For a second screen facing the customer: their bill as you ring it up, the UPI QR,
              then a thank you. Drag the window across if it opens here, and tap it once to fill the
              screen.
            </p>
            <Button size="lg" onClick={openScreen}>
              <Icon icon={MonitorSmartphone} size={18} />
              Open customer screen
            </Button>
          </section>
          {drawer ? (
            <section className="flex flex-col gap-2 border-b border-line pb-5">
              <h3 className="font-semibold">Cash drawer</h3>
              <p className="text-sm text-ink-2">
                On when this device is the outlet’s counter: start the day with the cash, cash in
                and out, and Close the day. Off on a phone that only bills now and then.
              </p>
              <Switch
                label="Cash drawer on this device"
                text="Cash drawer on this device"
                checked={drawer.on}
                onChange={drawer.onChange}
              />
            </section>
          ) : null}
          <StampQrSetup outletId={outletId} />
          <section className="flex flex-col gap-2 border-t border-line pt-5">
            <h3 className="font-semibold">Paper in the printer</h3>
            <Segmented
              label="Paper width"
              value={String(width)}
              options={[
                { value: '58', label: '58 mm' },
                { value: '80', label: '80 mm' },
              ]}
              onChange={(v) => {
                const next = v === '58' ? 58 : 80;
                setWidth(next);
                savePaperWidth(next);
              }}
            />
          </section>
        </div>
      </SheetContent>
    </Sheet>
  );
}
