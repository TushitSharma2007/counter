import { brand } from '@repo/config/brand';
import type { StoredShift } from '@repo/db';
import { NOTES, reconcile, type NoteCount, type ShiftSummary } from '@repo/pos-core';
import {
  Avatar,
  Button,
  cx,
  DenominationPad,
  formatINR,
  Icon,
  NumberPad,
  PriceTag,
  Segmented,
} from '@repo/ui';
import { Printer } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import type { TopBarProps } from '../components/TopBar.tsx';
import { CashCheck } from '../components/CashCheck.tsx';
import { noteCountText, safeCount, type CountMode } from '../lib/cash.ts';

function Frame({
  outletName,
  deviceCode,
  staff,
  endAction,
  children,
  banner,
}: {
  outletName: string;
  deviceCode: string;
  staff: { id: string; name: string };
  endAction: TopBarProps['endAction'];
  children: ReactNode;
  /** A strip under the top bar, e.g. "signed in offline". */
  banner?: ReactNode;
}) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-3 bg-ink px-3 text-canvas">
        <span className="font-display text-lg font-semibold">{brand.pos.name}</span>
        <span className="truncate text-sm text-canvas/70">
          {outletName} · {deviceCode}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Avatar name={staff.name} id={staff.id} size={32} />
          <span className="hidden text-sm font-medium sm:inline">{staff.name}</span>
          <button
            type="button"
            onClick={endAction.onClick}
            className="ml-1 flex h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={endAction.icon} size={18} />
            {endAction.label}
          </button>
        </div>
      </header>
      {banner}
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center px-4 py-6">
        {children}
      </main>
    </div>
  );
}

type FrameProps = Omit<Parameters<typeof Frame>[0], 'children'>;

/** Before the first bill: count the cash in the drawer. */
export function StartDay({
  onStart,
  lastCountedPaise,
  lastCount,
  onNoDrawer,
  ...frame
}: FrameProps & {
  onStart: (openingCashPaise: number, openingCount?: NoteCount) => Promise<void>;
  /** Yesterday's counted cash, offered as a one-tap answer. */
  lastCountedPaise?: number;
  lastCount?: NoteCount;
  /** A personal device (an owner's phone): bill without a cash drawer here. */
  onNoDrawer?: () => void;
}) {
  // Note by note: last close's notes are the check, and the first count is where it starts.
  const [mode, setMode] = useState<CountMode>('notes');
  const [value, setValue] = useState('');
  const [count, setCount] = useState<NoteCount>({});
  const [busy, setBusy] = useState(false);
  const paise = mode === 'notes' ? (safeCount(count) ?? 0) : Number(value || '0') * 100;
  const matchesLast =
    lastCount !== undefined &&
    NOTES.every((n) => (count[`${n}`] ?? 0) === (lastCount[`${n}`] ?? 0));

  const start = () => {
    if (busy) return;
    setBusy(true);
    onStart(paise, mode === 'notes' ? count : undefined).catch(() => {
      setBusy(false);
    });
  };

  return (
    <Frame {...frame}>
      <div
        className={cx(
          'grid items-start gap-8',
          mode === 'notes' ? 'md:grid-cols-[1fr_23rem]' : 'md:grid-cols-[1fr_18rem]',
        )}
      >
        <div className="flex flex-col gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold">Start the day</h1>
            <p className="mt-1 text-ink-2">
              Count the cash in the drawer before the first bill. At day close you count it again,
              and the log book shows if anything is short.
            </p>
          </div>
          <Segmented
            label="How to count"
            value={mode}
            onChange={setMode}
            options={[
              { value: 'total', label: 'Enter the total' },
              { value: 'notes', label: 'Count notes' },
            ]}
            className="md:self-start"
          />
          <div className="flex items-baseline justify-between border-y border-line py-4">
            <span className="text-ink-2">Cash in the drawer</span>
            <PriceTag paise={paise} size="xl" className="!text-[44px]" />
          </div>
          {mode === 'notes' && lastCount && Object.values(count).some((n) => n > 0) ? (
            <p role="status" className="num text-base">
              {matchesLast ? (
                <span className="font-semibold text-success">
                  Matches last close, note for note
                </span>
              ) : (
                <span className="font-semibold text-danger">
                  Not what last close left ({formatINR(safeCount(lastCount) ?? 0)}). Count again, or
                  tell the manager.
                </span>
              )}
            </p>
          ) : null}
          {mode === 'notes' && !lastCount ? (
            <p className="text-sm text-ink-2">
              First count on this counter: from now on, opening checks each note against what the
              last close left.
            </p>
          ) : null}
          {lastCountedPaise !== undefined && lastCountedPaise > 0 ? (
            <button
              type="button"
              onClick={() => {
                setValue(String(lastCountedPaise / 100));
                if (lastCount) setCount(lastCount);
                else setMode('total');
              }}
              className="h-12 self-start rounded-md border border-line-strong bg-surface px-4 text-base font-medium active:bg-sunken"
            >
              Same as last close · {formatINR(lastCountedPaise)}
            </button>
          ) : null}
          <Button
            variant="accent"
            size="lg"
            disabled={busy}
            onClick={start}
            className="text-lg md:self-start"
          >
            Start the day with {formatINR(paise)}
          </Button>
          {onNoDrawer ? (
            <button
              type="button"
              onClick={onNoDrawer}
              className="h-12 self-start px-1 text-base font-medium text-ink-2 underline underline-offset-2"
            >
              No cash drawer on this device
            </button>
          ) : null}
        </div>
        {mode === 'notes' ? (
          <DenominationPad
            label="Opening cash, note by note"
            denominations={NOTES}
            value={count}
            onChange={setCount}
            {...(lastCount ? { expected: lastCount, expectedLabel: 'Last close' } : {})}
          />
        ) : (
          <NumberPad
            label="Opening cash"
            value={value}
            onChange={setValue}
            doubleZero
            maxLength={6}
            captureKeyboard
            onEnter={start}
            className="self-start"
          />
        )}
      </div>
    </Frame>
  );
}

/** Right after closing: the day's page, ready to print and keep with the cash. */
export function DayClosed({
  shift,
  summary,
  onPrint,
  onDone,
  ...frame
}: FrameProps & {
  shift: StoredShift;
  summary: ShiftSummary;
  onPrint: () => void;
  onDone: () => void;
}) {
  const close = shift.close;
  const check = reconcile(
    {
      cashPaise: summary.expectedCashPaise,
      upiPaise: summary.expectedUpiPaise,
      cardPaise: summary.expectedCardPaise,
    },
    {
      cashPaise: close?.countedCashPaise ?? 0,
      upiPaise: close?.countedUpiPaise ?? null,
      cardPaise: close?.countedCardPaise ?? null,
    },
  );
  return (
    <Frame {...frame}>
      <div className="flex flex-col gap-4">
        <div>
          <h1 className="font-display text-3xl font-semibold">Day closed</h1>
          <p className="mt-1 text-ink-2">
            {summary.bills} {summary.bills === 1 ? 'bill' : 'bills'} ·{' '}
            {formatINR(summary.salesPaise)} in sales. It&rsquo;s in the log book for the owner.
          </p>
        </div>
        <div className="rounded-lg border border-line bg-surface px-4 py-2">
          <CashCheck check={check} />
          {close?.closingCount ? (
            <p className="num border-t border-line py-2 text-sm text-ink-2">
              Counted: {noteCountText(close.closingCount)}
            </p>
          ) : null}
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <Button size="lg" onClick={onPrint}>
            <Icon icon={Printer} size={18} />
            Print day close slip
          </Button>
          <Button variant="primary" size="lg" onClick={onDone}>
            Done
          </Button>
        </div>
      </div>
    </Frame>
  );
}
