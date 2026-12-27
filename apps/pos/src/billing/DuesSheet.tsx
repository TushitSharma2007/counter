import { fetchCustomerDue } from '@repo/db';
import { makeReceipt, type TakenBy } from '@repo/pos-core';
import {
  Button,
  formatINR,
  Input,
  PriceTag,
  Segmented,
  Sheet,
  SheetContent,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';
import { PAYMENT_MODES } from './options.ts';
import { outbox } from './sync.ts';

const PHONE = /^[6-9]\d{9}$/;
const day = new Intl.DateTimeFormat('en-IN', {
  timeZone: 'Asia/Kolkata',
  day: 'numeric',
  month: 'short',
});

/** A customer pays back what they owe: looked up by number, taken here, synced like a bill. */
export function DuesSheet({
  open,
  orgId,
  startPhone,
  startAmountPaise,
  device,
  shiftId,
  by,
  dayCloseHour,
  businessDay,
  onClose,
  onReceived,
}: {
  open: boolean;
  orgId: string;
  /** The number on the bill, if any. */
  startPhone: string;
  /** Clear due on a bill: what that bill owes. */
  startAmountPaise?: number | undefined;
  device: { id: string };
  shiftId: string | undefined;
  by: { membershipId: string | null; name: string };
  dayCloseHour: number;
  /** The counter's open day, when its drawer is open. */
  businessDay?: string | undefined;
  onClose: () => void;
  /** After a payment is queued: sync it and refresh the drawer. */
  onReceived: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Customer dues"
        description="What a customer owes from bills on due, and paying it back."
        className="!max-w-lg"
      >
        {open ? (
          <DuesBody
            orgId={orgId}
            startPhone={startPhone}
            startAmountPaise={startAmountPaise}
            device={device}
            shiftId={shiftId}
            by={by}
            dayCloseHour={dayCloseHour}
            businessDay={businessDay}
            onReceived={onReceived}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function DuesBody({
  orgId,
  startPhone,
  startAmountPaise,
  device,
  shiftId,
  by,
  dayCloseHour,
  businessDay,
  onReceived,
}: {
  orgId: string;
  startPhone: string;
  /** Clear due on a bill: what that bill owes. */
  startAmountPaise?: number | undefined;
  device: { id: string };
  shiftId: string | undefined;
  by: { membershipId: string | null; name: string };
  dayCloseHour: number;
  businessDay?: string | undefined;
  onReceived: () => void;
}) {
  const online = useOnline();
  const queryClient = useQueryClient();
  const [phone, setPhone] = useState(startPhone);
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<TakenBy | 'split'>('cash');
  /** Cash + UPI: the cash part; the rest is UPI. */
  const [cashPart, setCashPart] = useState('');
  const valid = PHONE.test(phone);
  const due = useQuery({
    queryKey: ['customer-due', orgId, phone],
    enabled: valid && online,
    queryFn: () => fetchCustomerDue(db, orgId, phone),
  });
  const balance = due.data?.balancePaise;
  const suggested =
    startAmountPaise !== undefined && phone === startPhone ? startAmountPaise : (balance ?? 0);
  const amountPaise = amount ? Math.round(Number(amount) * 100) : suggested;
  const cashPaise = cashPart ? Math.round(Number(cashPart) * 100) : 0;
  const splitOk = mode !== 'split' || (cashPaise > 0 && cashPaise < amountPaise);
  const canTake = valid && amountPaise > 0 && Number.isInteger(amountPaise) && splitOk;

  const take = async () => {
    if (!canTake) return;
    // Cash + UPI is two receipts, so each counts where it belongs (cash in the drawer).
    const parts: { mode: TakenBy; amountPaise: number }[] =
      mode === 'split'
        ? [
            { mode: 'cash', amountPaise: cashPaise },
            { mode: 'upi', amountPaise: amountPaise - cashPaise },
          ]
        : [{ mode, amountPaise }];
    const now = new Date().toISOString();
    for (const part of parts) {
      await outbox.addReceipt(
        makeReceipt({
          kind: 'due',
          deviceId: device.id,
          shiftId: shiftId ?? null,
          customerPhone: phone,
          mode: part.mode,
          amountPaise: part.amountPaise,
          by,
          now,
          dayCloseHour,
          ...(businessDay ? { businessDay } : {}),
        }),
      );
    }
    toast({ title: `${formatINR(amountPaise)} due received`, tone: 'success' });
    setAmount('');
    setCashPart('');
    onReceived();
    // The balance changes once the payment reaches the server.
    window.setTimeout(() => {
      void queryClient.invalidateQueries({ queryKey: ['customer-due', orgId, phone] });
    }, 1500);
  };

  return (
    <div className="flex flex-col gap-5">
      <Input
        label="Customer phone"
        inputMode="numeric"
        autoComplete="off"
        prefix="+91"
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
          setAmount('');
        }}
        {...(phone.length === 10 && !valid ? { error: 'That isn’t a mobile number' } : {})}
      />

      {valid && !online ? (
        <p className="rounded-md bg-sunken p-4 text-base">
          Offline: the balance shows once the internet is back. You can still take a payment; it
          syncs later.
        </p>
      ) : null}
      {valid && online && due.isPending ? <p className="text-ink-2">Looking up…</p> : null}
      {valid && due.isError ? (
        <p className="text-danger">Couldn&rsquo;t look up this number. Try again.</p>
      ) : null}

      {due.data ? (
        <div className="flex flex-col">
          <div className="flex items-baseline justify-between border-b border-line pb-3">
            <span>
              <span className="font-semibold">{due.data.name ?? 'Customer'}</span>
              <span className="block text-sm text-ink-2">
                {due.data.balancePaise > 0
                  ? 'Still owes'
                  : due.data.balancePaise < 0
                    ? 'Paid more than owed'
                    : 'Nothing owed'}
              </span>
            </span>
            <PriceTag
              paise={Math.abs(due.data.balancePaise)}
              size="xl"
              className={due.data.balancePaise > 0 ? 'text-danger' : ''}
            />
          </div>
          {due.data.entries.length > 0 ? (
            <ul aria-label="Due history" className="mt-1">
              {due.data.entries.slice(0, 8).map((e, i) => (
                <li key={i} className="flex justify-between border-b border-line py-2 text-sm">
                  <span>
                    {e.kind === 'bill'
                      ? `Bill ${e.billNumber ?? ''} on due`
                      : `Paid back by ${e.mode.toUpperCase()}`}
                    <span className="block text-ink-2">{day.format(new Date(e.at))}</span>
                  </span>
                  <span className="num">
                    {e.kind === 'bill' ? '+' : '−'}
                    {formatINR(e.amountPaise)}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {valid ? (
        <div className="flex flex-col gap-3 border-t border-line pt-4">
          <Input
            label="Amount received"
            numeric
            prefix="₹"
            placeholder={suggested > 0 ? String(suggested / 100) : '0'}
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 7));
            }}
          />
          <Segmented
            label="Received by"
            value={mode}
            options={[...PAYMENT_MODES, { value: 'split' as const, label: 'Cash + UPI' }]}
            onChange={setMode}
          />
          {mode === 'split' ? (
            <div className="flex items-end gap-3">
              <Input
                label="Cash"
                numeric
                prefix="₹"
                value={cashPart}
                onChange={(e) => {
                  setCashPart(e.target.value.replace(/[^\d]/g, '').slice(0, 7));
                }}
                className="flex-1"
                {...(cashPart && !splitOk ? { error: 'Less than the amount received' } : {})}
              />
              <p className="flex-1 pb-3">
                <span className="block text-sm text-ink-2">UPI</span>
                <span className="num font-semibold">
                  {formatINR(Math.max(0, amountPaise - cashPaise))}
                </span>
              </p>
            </div>
          ) : null}
          <Button variant="accent" size="lg" disabled={!canTake} onClick={() => void take()}>
            Take {formatINR(canTake ? amountPaise : 0)}
          </Button>
        </div>
      ) : (
        <p className="text-ink-2">Type the customer&rsquo;s number to see what they owe.</p>
      )}
    </div>
  );
}
