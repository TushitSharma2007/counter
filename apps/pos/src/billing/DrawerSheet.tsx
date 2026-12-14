import type { StoredShift } from '@repo/db';
import {
  NOTES,
  reconcile,
  type CashMovement,
  type CashPurpose,
  type NoteCount,
  type ShiftSummary,
} from '@repo/pos-core';
import {
  Button,
  cx,
  DenominationPad,
  formatINR,
  Icon,
  Input,
  NumberPad,
  parseRupees,
  PriceTag,
  Segmented,
  Sheet,
  SheetContent,
  toast,
} from '@repo/ui';
import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { CashCheck } from '../components/CashCheck.tsx';
import { LedgerRow } from '../components/Ledger.tsx';
import {
  CASH_REASONS,
  DRAWER_EXPENSES,
  movementKind,
  movementLabel,
  PURPOSES,
  safeCount,
  type CountMode,
} from '../lib/cash.ts';
import type { CloseInput, MoveInput } from './drawer.ts';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

type View = 'summary' | CashMovement['kind'] | 'close';

const TITLE: Record<View, string> = {
  summary: 'Cash drawer',
  in: 'Cash in',
  out: 'Cash out',
  close: 'Close the day',
};

/** The drawer during the day: what should be in it, cash in or out, and closing the day. */
export function DrawerSheet({
  open,
  shift,
  summary,
  onClose,
  onMove,
  onCloseDay,
  initialView = 'summary',
}: {
  open: boolean;
  shift: StoredShift;
  summary: ShiftSummary;
  onClose: () => void;
  onMove: (movement: MoveInput) => Promise<void>;
  onCloseDay: (counted: CloseInput) => Promise<void>;
  /** Close the day opens straight on counting the drawer. */
  initialView?: 'summary' | 'close';
}) {
  const [view, setView] = useState<View>(initialView);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setView('summary');
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        title={TITLE[view]}
        {...(view === 'summary'
          ? {
              description: `Started ${time.format(new Date(shift.open.openedAt))} by ${shift.open.openedByName}`,
            }
          : {})}
        className="!max-w-lg"
      >
        {view === 'summary' ? (
          <div className="flex flex-col gap-5">
            <div className="flex items-baseline justify-between border-b border-line pb-3">
              <span className="text-ink-2">Should be in the drawer</span>
              <PriceTag paise={summary.expectedCashPaise} size="xl" />
            </div>
            <div>
              <LedgerRow label="Opening cash" paise={shift.open.openingCashPaise} />
              <LedgerRow
                label="Cash sales"
                detail="What bills took, after change"
                paise={summary.cashSalesPaise}
                sign="+"
              />
              {summary.receiptsCashPaise !== 0 ? (
                <LedgerRow
                  label="Dues and advances"
                  detail="Taken in cash, less advances given back"
                  paise={Math.abs(summary.receiptsCashPaise)}
                  sign={summary.receiptsCashPaise > 0 ? '+' : '−'}
                />
              ) : null}
              {shift.movements.map((m) => (
                <LedgerRow
                  key={m.id}
                  label={movementLabel(m)}
                  detail={`${movementKind(m)} · ${time.format(new Date(m.at))} · ${m.byName}`}
                  paise={m.amountPaise}
                  sign={m.kind === 'in' ? '+' : '−'}
                />
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="lg"
                onClick={() => {
                  setView('in');
                }}
              >
                Cash in
              </Button>
              <Button
                size="lg"
                onClick={() => {
                  setView('out');
                }}
              >
                Cash out
              </Button>
            </div>

            <dl className="grid grid-cols-3 gap-3 border-t border-line pt-4">
              <div>
                <dt className="text-sm text-ink-2">Sales</dt>
                <dd className="num font-medium">{formatINR(summary.salesPaise)}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">UPI</dt>
                <dd className="num font-medium">{formatINR(summary.upiSalesPaise)}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Card</dt>
                <dd className="num font-medium">{formatINR(summary.cardSalesPaise)}</dd>
              </div>
              {summary.onlineSalesPaise > 0 ? (
                <div>
                  <dt className="text-sm text-ink-2">Zomato, Swiggy</dt>
                  <dd className="num font-medium">{formatINR(summary.onlineSalesPaise)}</dd>
                </div>
              ) : null}
              {summary.dueSalesPaise > 0 ? (
                <div>
                  <dt className="text-sm text-ink-2">On due</dt>
                  <dd className="num font-medium">{formatINR(summary.dueSalesPaise)}</dd>
                </div>
              ) : null}
              {summary.duesReceivedPaise + summary.advancesReceivedPaise > 0 ? (
                <div>
                  <dt className="text-sm text-ink-2">Dues, advances taken</dt>
                  <dd className="num font-medium">
                    {formatINR(summary.duesReceivedPaise + summary.advancesReceivedPaise)}
                  </dd>
                </div>
              ) : null}
              {summary.drawerExpensePaise > 0 ? (
                <div>
                  <dt className="text-sm text-ink-2">Expenses paid</dt>
                  <dd className="num font-medium">{formatINR(summary.drawerExpensePaise)}</dd>
                </div>
              ) : null}
              <div>
                <dt className="text-sm text-ink-2">Bills</dt>
                <dd className="num font-medium">{summary.bills}</dd>
              </div>
              <div>
                <dt className="text-sm text-ink-2">Voids</dt>
                <dd className="num font-medium">{summary.voids}</dd>
              </div>
            </dl>

            <Button
              variant="primary"
              size="lg"
              onClick={() => {
                setView('close');
              }}
            >
              Close the day
            </Button>
          </div>
        ) : null}

        {view === 'in' || view === 'out' ? (
          <MoveForm
            key={view}
            kind={view}
            onBack={() => {
              setView('summary');
            }}
            onSave={async (movement) => {
              await onMove(movement);
              toast({
                title: `${movementKind(movement)} noted`,
                description: `${formatINR(movement.amountPaise)} · ${movementLabel(movement)}`,
                tone: 'success',
              });
              setView('summary');
            }}
          />
        ) : null}

        {view === 'close' ? (
          <CloseForm
            summary={summary}
            onBack={() => {
              setView('summary');
            }}
            onSave={async (counted) => {
              await onCloseDay(counted);
              setView('summary');
            }}
          />
        ) : null}
      </SheetContent>
    </Sheet>
  );
}

function BackButton({ onBack }: { onBack: () => void }) {
  return (
    <Button variant="ghost" className="-ml-2 self-start" onClick={onBack}>
      <Icon icon={ArrowLeft} size={18} />
      Cash drawer
    </Button>
  );
}

function Chips({
  label,
  options,
  value,
  onPick,
}: {
  label: string;
  options: readonly string[];
  value: string;
  onPick: (v: string) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-2 text-sm font-medium">{label}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((r) => (
          <button
            key={r}
            type="button"
            aria-pressed={value === r}
            onClick={() => {
              onPick(r);
            }}
            className={cx(
              'h-11 rounded-md border px-3 text-sm font-medium',
              value === r
                ? 'border-accent bg-accent-soft'
                : 'border-line-strong bg-surface active:bg-sunken',
            )}
          >
            {r}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function MoveForm({
  kind,
  onBack,
  onSave,
}: {
  kind: CashMovement['kind'];
  onBack: () => void;
  onSave: (movement: MoveInput) => Promise<void>;
}) {
  const [purpose, setPurpose] = useState<CashPurpose>(kind === 'in' ? 'top_up' : 'expense');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const paise = Number(amount || '0') * 100;
  const typed = reason.trim();
  // Top-ups and withdrawals say what they are; a note is optional. An expense's category is its
  // reason unless something is typed (e.g. who was paid); anything else needs a reason.
  const finalReason =
    purpose === 'top_up'
      ? typed || 'Change top-up'
      : purpose === 'withdrawal'
        ? typed || 'Owner took cash'
        : purpose === 'expense'
          ? typed || category
          : typed;
  const ok =
    paise > 0 && finalReason.length > 0 && (purpose !== 'expense' || category !== '') && !busy;

  const save = () => {
    if (!ok) return;
    setBusy(true);
    onSave({
      kind,
      purpose,
      ...(purpose === 'expense' ? { category } : {}),
      amountPaise: paise,
      reason: finalReason,
    }).catch(() => {
      setBusy(false);
      toast({ title: 'Couldn’t save', tone: 'danger' });
    });
  };

  return (
    <div className="flex flex-col gap-4">
      <BackButton onBack={onBack} />
      <Segmented
        label={kind === 'in' ? 'Cash in for' : 'Cash out for'}
        size="lg"
        value={purpose}
        options={PURPOSES[kind]}
        onChange={(next) => {
          setPurpose(next);
          setReason('');
        }}
      />
      <div className="flex items-baseline justify-between border-b border-line pb-3">
        <span className="text-ink-2">{kind === 'in' ? 'Put into the drawer' : 'Taken out'}</span>
        <PriceTag paise={paise} size="xl" />
      </div>
      <NumberPad
        label={kind === 'in' ? 'Cash in amount' : 'Cash out amount'}
        value={amount}
        onChange={setAmount}
        doubleZero
        maxLength={6}
      />
      {purpose === 'expense' ? (
        <Chips
          label="What was it for?"
          options={DRAWER_EXPENSES}
          value={category}
          onPick={setCategory}
        />
      ) : null}
      {purpose === 'other' ? (
        <Chips label="Reason" options={CASH_REASONS[kind]} value={reason} onPick={setReason} />
      ) : null}
      <Input
        label={
          purpose === 'other'
            ? 'Or type a reason'
            : purpose === 'expense'
              ? 'Paid to, or a note (optional)'
              : 'Note (optional)'
        }
        hideLabel={purpose === 'other'}
        placeholder={
          purpose === 'other'
            ? 'Or type a reason'
            : purpose === 'expense'
              ? 'e.g. Sanchi milk, 20 litres'
              : ''
        }
        value={purpose === 'other' && CASH_REASONS[kind].some((r) => r === reason) ? '' : reason}
        maxLength={200}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {purpose === 'expense' ? (
        <p className="text-sm text-ink-2">It also goes into Expenses for the owner.</p>
      ) : null}
      <Button variant="accent" size="lg" disabled={!ok} onClick={save}>
        {kind === 'in' ? 'Note cash in' : 'Note cash out'} · {formatINR(paise)}
      </Button>
    </div>
  );
}

/** A rupee field for UPI and card: blank means "not checked". */
function received(text: string): number | null | undefined {
  if (text.trim() === '') return null;
  return parseRupees(text);
}

function CloseForm({
  summary,
  onBack,
  onSave,
}: {
  summary: ShiftSummary;
  onBack: () => void;
  onSave: (counted: CloseInput) => Promise<void>;
}) {
  const [mode, setMode] = useState<CountMode>('notes');
  const [counted, setCounted] = useState('');
  const [count, setCount] = useState<NoteCount>({});
  const [upi, setUpi] = useState('');
  const [card, setCard] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const cashPaise = mode === 'notes' ? (safeCount(count) ?? 0) : Number(counted || '0') * 100;
  const cashDone = mode === 'notes' ? Object.values(count).some((n) => n > 0) : counted !== '';
  const upiPaise = received(upi);
  const cardPaise = received(card);
  const check = reconcile(
    {
      cashPaise: summary.expectedCashPaise,
      upiPaise: summary.expectedUpiPaise,
      cardPaise: summary.expectedCardPaise,
    },
    {
      cashPaise: cashDone ? cashPaise : null,
      upiPaise: upiPaise ?? null,
      cardPaise: cardPaise ?? null,
    },
  );
  const ok = cashDone && upiPaise !== undefined && cardPaise !== undefined && !busy;
  const short = check.final.differencePaise < 0;

  const save = () => {
    if (!ok) return;
    setBusy(true);
    onSave({
      countedCashPaise: cashPaise,
      ...(mode === 'notes' ? { closingCount: count } : {}),
      countedUpiPaise: upiPaise,
      countedCardPaise: cardPaise,
      note,
    }).catch(() => {
      setBusy(false);
      toast({ title: 'Couldn’t close the day', tone: 'danger' });
    });
  };

  return (
    <div className="flex flex-col gap-5">
      <BackButton onBack={onBack} />
      <section aria-labelledby="close-cash" className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between">
          <h3 id="close-cash" className="font-display text-xl font-semibold">
            Cash in the drawer
          </h3>
          <PriceTag paise={cashPaise} size="lg" />
        </div>
        <Segmented
          label="How to count"
          value={mode}
          onChange={setMode}
          options={[
            { value: 'notes', label: 'Count notes' },
            { value: 'total', label: 'Enter the total' },
          ]}
        />
        {mode === 'notes' ? (
          <DenominationPad
            label="Cash counted, note by note"
            denominations={NOTES}
            value={count}
            onChange={setCount}
          />
        ) : (
          <NumberPad
            label="Counted cash"
            value={counted}
            onChange={setCounted}
            doubleZero
            maxLength={6}
          />
        )}
      </section>

      <section aria-labelledby="close-bank" className="flex flex-col gap-3">
        <div>
          <h3 id="close-bank" className="font-display text-xl font-semibold">
            UPI and card
          </h3>
          <p className="text-sm text-ink-2">
            From the UPI app and the card machine&rsquo;s settlement. Leave blank to skip.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Input
            label="UPI received"
            prefix="₹"
            numeric
            inputMode="decimal"
            value={upi}
            onChange={(e) => {
              setUpi(e.target.value);
            }}
            {...(upiPaise === undefined ? { error: 'Enter the amount in rupees' } : {})}
          />
          <Input
            label="Card total"
            prefix="₹"
            numeric
            inputMode="decimal"
            value={card}
            onChange={(e) => {
              setCard(e.target.value);
            }}
            {...(cardPaise === undefined ? { error: 'Enter the amount in rupees' } : {})}
          />
        </div>
      </section>

      <CashCheck check={check} />

      <Input
        label="Note for the owner (optional)"
        placeholder={short ? 'e.g. gave ₹50 change from my pocket' : ''}
        value={note}
        maxLength={500}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <Button variant="primary" size="lg" disabled={!ok} onClick={save}>
        Close the day
      </Button>
    </div>
  );
}
