import {
  applyAdvance,
  cashChange,
  type PaidBy,
  type PaymentPart,
  type TakenBy,
} from '@repo/pos-core';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Icon,
  Input,
  NumberPad,
  PriceTag,
  Segmented,
} from '@repo/ui';
import { Users, X } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_MODES } from './options.ts';
import { UpiQr } from './UpiQr.tsx';

export type PayChoice = TakenBy | 'cashupi' | 'due' | 'split';
type Choice = PayChoice;

const MODE_LABEL: Record<PaidBy, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  due: 'On due',
  advance: 'Advance',
  online: 'Online',
};

const CHOICES: { value: Choice; label: string }[] = [
  ...PAYMENT_MODES,
  { value: 'cashupi', label: 'Cash + UPI' },
  { value: 'due', label: 'On due' },
  { value: 'split', label: 'Split' },
];

const PART_MODES: { value: Exclude<PaidBy, 'advance' | 'online'>; label: string }[] = [
  ...PAYMENT_MODES,
  { value: 'due', label: 'On due' },
];

/** Note amounts a customer is likely to hand over for this total. */
function quickAmounts(totalPaise: number): number[] {
  const rupees = totalPaise / 100;
  // ₹405 → Exact, ₹450, ₹500, ₹1,000; ₹149 → Exact, ₹150, ₹200, ₹500.
  const ups = [50, 100, 500, 1000, 2000].map((step) => Math.ceil(rupees / step) * step);
  return [...new Set([rupees, ...ups])].filter((r) => r >= rupees).slice(0, 4);
}

type Upi = { vpa: string; payeeName: string } | undefined;

export interface Customer {
  phone: string;
  name: string;
}

export interface PaidExtras {
  /** Typed here for a due: put on the bill. */
  customer?: Customer;
  /** The advance was more than the bill: what was handed back, and how. */
  giveBack?: { paise: number; mode: TakenBy };
}

const PHONE = /^[6-9]\d{9}$/;

export function PayDialog({
  open,
  totalPaise,
  initialMode,
  upi,
  advancePaise = 0,
  customer,
  onClose,
  onSplit,
  onPaid,
}: {
  open: boolean;
  totalPaise: number;
  initialMode: Choice;
  /** The outlet's UPI ID and the name customers see; undefined when not set up. */
  upi: Upi;
  /** Advance already taken for this order: it pays first. */
  advancePaise?: number;
  /** The customer on the bill, if any (a due needs one). */
  customer: Customer;
  onClose: () => void;
  /** A bill each, by items (when there is something to split). */
  onSplit?: () => void;
  onPaid: (payments: PaymentPart[], extras: PaidExtras) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? (
        <PayBody
          totalPaise={totalPaise}
          initialMode={initialMode}
          upi={upi}
          advancePaise={advancePaise}
          customer={customer}
          onPaid={onPaid}
          {...(onSplit ? { onSplit } : {})}
        />
      ) : null}
    </Dialog>
  );
}

function PayBody({
  totalPaise,
  initialMode,
  upi,
  advancePaise,
  customer,
  onPaid,
  onSplit,
}: {
  totalPaise: number;
  initialMode: Choice;
  upi: Upi;
  advancePaise: number;
  customer: Customer;
  onPaid: (payments: PaymentPart[], extras: PaidExtras) => void;
  onSplit?: () => void;
}) {
  const advance = applyAdvance(totalPaise, advancePaise);
  /** What's left once the advance has paid its part. */
  const toPay = advance.leftToPayPaise;
  const advancePart: PaymentPart[] =
    advance.usePaise > 0 ? [{ mode: 'advance', amountPaise: advance.usePaise }] : [];

  const [choice, setChoice] = useState<Choice>(initialMode);
  const [received, setReceived] = useState(String(toPay / 100));
  const receivedPaise = Number(received || '0') * 100;
  const change = cashChange(toPay, receivedPaise);
  const [giveBackMode, setGiveBackMode] = useState<TakenBy>('cash');

  // Cash + UPI: the cash handed over; the rest is paid by UPI.
  const [cashPart, setCashPart] = useState('');
  const cashPartPaise = Number(cashPart || '0') * 100;
  const upiPartPaise = toPay - cashPartPaise;
  const cashUpiOk = cashPartPaise > 0 && upiPartPaise > 0;

  // The customer, for a due: from the bill, or typed here.
  const [phone, setPhone] = useState(customer.phone);
  const [name, setName] = useState(customer.name);
  const customerOk = PHONE.test(phone) && name.trim().length > 0;

  // Split: parts taken so far, and the part being added.
  const [parts, setParts] = useState<PaymentPart[]>([]);
  const remaining = toPay - parts.reduce((s, p) => s + p.amountPaise, 0);
  const [partMode, setPartMode] = useState<Exclude<PaidBy, 'advance' | 'online'>>('cash');
  const [partAmount, setPartAmount] = useState('');
  const partPaise = partAmount ? Number(partAmount) * 100 : remaining;
  const partOk = partPaise > 0 && partPaise <= remaining;
  const splitHasDue = parts.some((p) => p.mode === 'due');
  const needsCustomer =
    toPay > 0 && (choice === 'due' || (choice === 'split' && (splitHasDue || partMode === 'due')));

  const canConfirm =
    toPay === 0
      ? true
      : choice === 'split'
        ? remaining === 0 && parts.length > 0 && (!splitHasDue || customerOk)
        : choice === 'cashupi'
          ? cashUpiOk
          : choice === 'cash'
            ? change >= 0
            : choice === 'due'
              ? customerOk
              : true;

  const confirm = () => {
    if (!canConfirm) return;
    const extras: PaidExtras = {
      ...((choice === 'due' || (choice === 'split' && splitHasDue)) && toPay > 0
        ? { customer: { phone, name: name.trim() } }
        : {}),
      ...(advance.giveBackPaise > 0
        ? { giveBack: { paise: advance.giveBackPaise, mode: giveBackMode } }
        : {}),
    };
    if (toPay === 0) onPaid(advancePart, extras);
    else if (choice === 'split') onPaid([...advancePart, ...parts], extras);
    else if (choice === 'cashupi')
      onPaid(
        [
          ...advancePart,
          { mode: 'cash', amountPaise: cashPartPaise },
          { mode: 'upi', amountPaise: upiPartPaise },
        ],
        extras,
      );
    else if (choice === 'cash')
      onPaid(
        [...advancePart, { mode: 'cash', amountPaise: toPay, tenderedPaise: receivedPaise }],
        extras,
      );
    else onPaid([...advancePart, { mode: choice, amountPaise: toPay }], extras);
  };

  const addPart = () => {
    if (!partOk) return;
    setParts([...parts, { mode: partMode, amountPaise: partPaise }]);
    setPartAmount('');
  };

  const customerFields = (
    <div className="grid gap-3 rounded-md bg-sunken p-4 sm:grid-cols-2">
      <p className="text-base sm:col-span-2">
        A due stays on the customer&rsquo;s number until they pay it back.
      </p>
      <Input
        label="Customer phone"
        inputMode="numeric"
        autoComplete="off"
        value={phone}
        onChange={(e) => {
          setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
        }}
        {...(phone.length === 10 && !PHONE.test(phone)
          ? { error: 'That isn’t a mobile number' }
          : {})}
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
    </div>
  );

  return (
    <DialogContent
      title="Take payment"
      size="lg"
      footer={
        <>
          {onSplit ? (
            <Button size="lg" className="sm:mr-auto" onClick={onSplit}>
              <Icon icon={Users} size={18} />
              Split by person
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="lg"
            disabled={!canConfirm}
            onClick={confirm}
            className="w-full text-lg sm:w-auto sm:min-w-56"
          >
            {toPay > 0 && choice === 'due'
              ? 'Bill on due'
              : toPay === 0 || choice === 'cash' || choice === 'split' || choice === 'cashupi'
                ? 'Bill paid'
                : 'Payment received'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col border-b border-line pb-3">
          <div className="flex items-baseline justify-between">
            <span className="text-ink-2">Total</span>
            <PriceTag
              paise={totalPaise}
              size="xl"
              className={advance.usePaise > 0 ? '' : '!text-[44px]'}
            />
          </div>
          {advance.usePaise > 0 ? (
            <>
              <div className="flex items-baseline justify-between py-1">
                <span className="text-ink-2">Advance paid</span>
                <PriceTag paise={-advance.usePaise} size="lg" />
              </div>
              <div className="flex items-baseline justify-between">
                <span className="font-semibold">Left to pay</span>
                <PriceTag paise={toPay} size="xl" className="!text-[44px]" />
              </div>
            </>
          ) : null}
        </div>

        {toPay === 0 ? (
          advance.giveBackPaise > 0 ? (
            <div className="flex flex-col gap-3 rounded-md bg-sunken p-4">
              <p className="text-base">
                The advance covers the bill. Give back{' '}
                <strong className="num">{formatINR(advance.giveBackPaise)}</strong> to the customer.
              </p>
              <Segmented
                label="Give back by"
                value={giveBackMode}
                options={PAYMENT_MODES}
                onChange={setGiveBackMode}
              />
            </div>
          ) : (
            <p className="rounded-md bg-sunken p-4 text-base">
              {advancePart.length > 0
                ? 'The advance covers the bill.'
                : 'Nothing to pay on this bill.'}
            </p>
          )
        ) : (
          <Segmented
            label="Payment mode"
            size="lg"
            value={choice}
            options={CHOICES}
            onChange={setChoice}
          />
        )}

        {toPay > 0 && choice === 'cash' ? (
          <div className="grid gap-4 sm:grid-cols-[1fr_17rem]">
            <div className="flex flex-col">
              <div className="flex items-baseline justify-between border-b border-line py-3">
                <span className="text-ink-2">Received</span>
                <PriceTag paise={receivedPaise} size="lg" />
              </div>
              <div className="flex items-baseline justify-between py-3">
                <span className="text-ink-2">
                  {change >= 0 ? 'Change to return' : 'Still to pay'}
                </span>
                <PriceTag
                  paise={Math.abs(change)}
                  size="lg"
                  className={change >= 0 ? 'text-success' : 'text-danger'}
                />
              </div>
              <div className="mt-auto grid grid-cols-2 gap-2">
                {quickAmounts(toPay).map((rupees, i) => (
                  <button
                    key={rupees}
                    type="button"
                    onClick={() => {
                      setReceived(String(rupees));
                    }}
                    className={cx(
                      'h-12 rounded-md border px-3 text-base font-medium',
                      receivedPaise === rupees * 100
                        ? 'border-accent bg-accent-soft'
                        : 'border-line-strong bg-surface active:bg-sunken',
                    )}
                  >
                    {i === 0 ? 'Exact' : formatINR(rupees * 100)}
                  </button>
                ))}
              </div>
            </div>
            <NumberPad
              label="Cash received"
              className="self-start"
              value={received}
              onChange={setReceived}
              doubleZero
              maxLength={6}
              captureKeyboard
              onEnter={confirm}
            />
          </div>
        ) : null}

        {toPay > 0 && choice === 'cashupi' ? (
          <div className="grid gap-4 sm:grid-cols-[1fr_17rem]">
            <div className="flex flex-col">
              <div className="flex items-baseline justify-between border-b border-line py-3">
                <span className="text-ink-2">Cash</span>
                <PriceTag paise={cashPartPaise} size="lg" />
              </div>
              <div className="flex items-baseline justify-between py-3">
                <span className="text-ink-2">UPI, the rest</span>
                <PriceTag
                  paise={Math.max(0, upiPartPaise)}
                  size="lg"
                  className={upiPartPaise < 0 ? 'text-danger' : ''}
                />
              </div>
              {cashUpiOk && upi ? (
                <UpiQr
                  vpa={upi.vpa}
                  payeeName={upi.payeeName}
                  amountPaise={upiPartPaise}
                  compact
                  note={`${upi.payeeName} bill`}
                />
              ) : (
                <p className="text-sm text-ink-2">
                  {cashPartPaise >= toPay && cashPart
                    ? 'That covers the whole bill: pick Cash instead.'
                    : 'Type the cash taken; the rest is paid by UPI.'}
                </p>
              )}
            </div>
            <NumberPad
              label="Cash taken"
              className="self-start"
              value={cashPart}
              onChange={setCashPart}
              doubleZero
              maxLength={6}
              captureKeyboard
              onEnter={confirm}
            />
          </div>
        ) : null}

        {toPay > 0 && choice === 'upi' && upi ? (
          <UpiQr
            vpa={upi.vpa}
            payeeName={upi.payeeName}
            amountPaise={toPay}
            note={`${upi.payeeName} bill`}
          />
        ) : null}
        {toPay > 0 && choice === 'upi' && !upi ? (
          <p className="rounded-md bg-sunken p-4 text-base">
            Ask the customer to pay {formatINR(toPay)} by UPI, then confirm. To show a QR with the
            amount filled in, the owner adds this outlet&rsquo;s UPI ID in My outlets.
          </p>
        ) : null}
        {toPay > 0 && choice === 'card' ? (
          <p className="rounded-md bg-sunken p-4 text-base">
            Charge {formatINR(toPay)} on the card machine, then confirm.
          </p>
        ) : null}
        {needsCustomer ? customerFields : null}

        {toPay > 0 && choice === 'split' ? (
          <div className="grid gap-4 sm:grid-cols-[1fr_17rem]">
            <div className="flex flex-col gap-3">
              <ul aria-label="Payments so far" className="flex flex-col">
                {parts.map((part, i) => (
                  <li
                    key={i}
                    className="flex items-center justify-between border-b border-line py-2"
                  >
                    <span className="font-medium">{MODE_LABEL[part.mode]}</span>
                    <span className="flex items-center gap-1">
                      <PriceTag paise={part.amountPaise} />
                      <Button
                        variant="ghost"
                        aria-label={`Remove ${MODE_LABEL[part.mode]} ${formatINR(part.amountPaise)}`}
                        className="w-tap px-0"
                        onClick={() => {
                          setParts(parts.filter((_, j) => j !== i));
                        }}
                      >
                        <Icon icon={X} size={16} />
                      </Button>
                    </span>
                  </li>
                ))}
                <li className="flex items-baseline justify-between py-2">
                  <span className="text-ink-2">{remaining === 0 ? 'All paid' : 'Left to pay'}</span>
                  <PriceTag
                    paise={remaining}
                    size="lg"
                    className={remaining === 0 ? 'text-success' : ''}
                  />
                </li>
              </ul>
              {remaining > 0 ? (
                <>
                  <Segmented
                    label="Pay part by"
                    value={partMode}
                    options={PART_MODES}
                    onChange={setPartMode}
                  />
                  {partMode === 'upi' && upi && partOk ? (
                    <UpiQr
                      vpa={upi.vpa}
                      payeeName={upi.payeeName}
                      amountPaise={partPaise}
                      compact
                      note={`${upi.payeeName} bill`}
                    />
                  ) : null}
                  <Button variant="primary" size="lg" disabled={!partOk} onClick={addPart}>
                    {partMode === 'due'
                      ? `Put ${formatINR(partOk ? partPaise : 0)} on due`
                      : `Add ${formatINR(partOk ? partPaise : 0)} by ${MODE_LABEL[partMode]}`}
                  </Button>
                  {!partOk && partAmount ? (
                    <p className="text-sm text-danger">That&rsquo;s more than is left to pay.</p>
                  ) : null}
                </>
              ) : null}
            </div>
            {remaining > 0 ? (
              <NumberPad
                label="Amount for this part"
                className="self-start"
                value={partAmount}
                onChange={setPartAmount}
                doubleZero
                maxLength={6}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </DialogContent>
  );
}
