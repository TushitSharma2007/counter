import type { TakenBy } from '@repo/pos-core';
import { Button, Dialog, DialogContent, formatINR, Input, Segmented } from '@repo/ui';
import { useState } from 'react';
import { PAYMENT_MODES } from './options.ts';
import type { AdvanceOrder } from './running.ts';
import { UpiQr } from './UpiQr.tsx';
import { useNow } from '../lib/now.ts';

const PHONE = /^[6-9]\d{9}$/;
const IST = 'Asia/Kolkata';

/** YYYY-MM-DD in India, `days` from now. */
function istDate(days: number): string {
  const d = new Date(Date.now() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', { timeZone: IST }).format(d);
}


/** Takes the bill on screen as an order for a later day, with an advance. */
export function AdvanceDialog({
  open,
  totalPaise,
  customer,
  upi,
  onClose,
  onSave,
}: {
  open: boolean;
  totalPaise: number;
  customer: { phone: string; name: string };
  upi: { vpa: string; payeeName: string } | undefined;
  onClose: () => void;
  onSave: (advance: Omit<AdvanceOrder, 'shiftId'>) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? (
        <AdvanceBody totalPaise={totalPaise} customer={customer} upi={upi} onSave={onSave} />
      ) : null}
    </Dialog>
  );
}

function AdvanceBody({
  totalPaise,
  customer,
  upi,
  onSave,
}: {
  totalPaise: number;
  customer: { phone: string; name: string };
  upi: { vpa: string; payeeName: string } | undefined;
  onSave: (advance: Omit<AdvanceOrder, 'shiftId'>) => void;
}) {
  const [phone, setPhone] = useState(customer.phone);
  const [name, setName] = useState(customer.name);
  const [date, setDate] = useState(istDate(1));
  const [time, setTime] = useState('11:00');
  const [note, setNote] = useState('');
  const [amount, setAmount] = useState('');
  const [mode, setMode] = useState<TakenBy>('cash');
  const now = useNow();

  const advancePaise = Math.round(Number(amount || '0') * 100);
  const scheduledFor = new Date(`${date}T${time || '00:00'}:00+05:30`);
  const when = Number.isNaN(scheduledFor.getTime()) ? undefined : scheduledFor;
  const errors = {
    phone: phone.length > 0 && !PHONE.test(phone) ? 'A 10-digit mobile number' : undefined,
    when: when && when.getTime() < now - 60_000 ? 'That time has passed' : undefined,
    amount: advancePaise > totalPaise ? 'More than the bill' : undefined,
  };
  const ok =
    PHONE.test(phone) &&
    name.trim().length > 0 &&
    when !== undefined &&
    !errors.when &&
    !errors.amount &&
    Number.isFinite(advancePaise) &&
    advancePaise >= 0;

  return (
    <DialogContent
      title="Advance order"
      description={`For a later day. ${formatINR(totalPaise)} bill; it waits under Running until then.`}
      size="lg"
      footer={
        <Button
          variant="accent"
          size="lg"
          disabled={!ok}
          className="w-full sm:w-auto sm:min-w-56"
          onClick={() => {
            if (!ok) return;
            onSave({
              customerPhone: phone,
              customerName: name.trim(),
              scheduledFor: when.toISOString(),
              note,
              advancePaise,
              mode,
            });
          }}
        >
          {advancePaise > 0 ? `Take ${formatINR(advancePaise)} and save` : 'Save without advance'}
        </Button>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Customer phone"
          inputMode="numeric"
          autoComplete="off"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
          }}
          {...(errors.phone ? { error: errors.phone } : {})}
        />
        <Input
          label="Name"
          autoComplete="off"
          maxLength={80}
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Input
          label="Collect on"
          type="date"
          min={istDate(0)}
          value={date}
          onChange={(e) => {
            setDate(e.target.value);
          }}
        />
        <Input
          label="At"
          type="time"
          value={time}
          onChange={(e) => {
            setTime(e.target.value);
          }}
          {...(errors.when ? { error: errors.when } : {})}
        />
        <Input
          label="Note for the order"
          placeholder="e.g. Birthday, pack in a box"
          maxLength={200}
          className="sm:col-span-2"
          value={note}
          onChange={(e) => {
            setNote(e.target.value);
          }}
        />
        <Input
          label="Advance taken"
          numeric
          prefix="₹"
          placeholder="0"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value.replace(/[^\d]/g, '').slice(0, 7));
          }}
          {...(errors.amount ? { error: errors.amount } : {})}
        />
        <Segmented label="Advance by" value={mode} options={PAYMENT_MODES} onChange={setMode} />
        {mode === 'upi' && upi && advancePaise > 0 && !errors.amount ? (
          <div className="sm:col-span-2">
            <UpiQr
              vpa={upi.vpa}
              payeeName={upi.payeeName}
              amountPaise={advancePaise}
              compact
              note={`${upi.payeeName} advance`}
            />
          </div>
        ) : null}
      </div>
    </DialogContent>
  );
}
