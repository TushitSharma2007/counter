import { minutesSince, sameTable, type TableSpec } from '@repo/pos-core';
import { Button, cx, Dialog, DialogClose, DialogContent, formatINR } from '@repo/ui';
import { useState } from 'react';
import { runningLabel, waited } from '../kitchen/labels.ts';
import { useNow } from '../lib/now.ts';
import { kitchenSummary } from './kitchen-summary.ts';
import type { RunningEntry } from './running.ts';

export interface TableMapProps {
  tables: TableSpec[];
  entries: RunningEntry[];
  /** The running order on screen now. */
  currentId: string | undefined;
  onFree: (table: string) => void;
  onResume: (entry: RunningEntry) => void;
  onMove: (entry: RunningEntry, table: string) => void;
  onJoin: (from: RunningEntry, into: RunningEntry) => void;
  /** Shift table from the bill: opens on "where to?" for this running order. */
  shiftFrom?: RunningEntry | undefined;
  /** Shift table for a bill not saved yet: a free table just changes its table. */
  shiftScreen?: { label: string; onPick: (table: string) => void } | undefined;
}

/** Every table at the outlet: free, or what is on it. Tap to open; move or join from here too. */
export function TableMapDialog({
  open,
  onClose,
  ...map
}: TableMapProps & { open: boolean; onClose: () => void }) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      {open ? (
        <DialogContent title="Tables" size="lg" className="!max-w-4xl">
          <TableMap {...map} />
          <DialogClose asChild>
            <Button className="sm:self-end">Close</Button>
          </DialogClose>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}

type Step =
  | { kind: 'open' }
  | { kind: 'pick' }
  | { kind: 'screen' }
  | { kind: 'where'; from: RunningEntry }
  | { kind: 'join'; from: RunningEntry; into: RunningEntry };

const GRID = 'grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5';

export function TableMap({
  tables,
  entries,
  currentId,
  onFree,
  onResume,
  onMove,
  onJoin,
  shiftFrom,
  shiftScreen,
}: TableMapProps) {
  const now = useNow();
  const [step, setStep] = useState<Step>(
    shiftFrom
      ? { kind: 'where', from: shiftFrom }
      : shiftScreen
        ? { kind: 'screen' }
        : { kind: 'open' },
  );

  const seated = entries.filter((e) => e.header.table !== null && !isLater(e));
  const unlisted = seated.filter((e) => !tables.some((t) => sameTable(t.name, e.header.table)));
  const areas = [...new Set(tables.map((t) => t.area))];
  const from = step.kind === 'where' || step.kind === 'join' ? step.from : undefined;
  const into = step.kind === 'join' ? step.into : undefined;

  const tapFree = (name: string) => {
    if (step.kind === 'where') {
      onMove(step.from, name);
      setStep({ kind: 'open' });
    } else if (step.kind === 'screen' && shiftScreen) {
      shiftScreen.onPick(name);
      setStep({ kind: 'open' });
    } else onFree(name);
  };
  const tapBusy = (entry: RunningEntry) => {
    if (step.kind === 'open') onResume(entry);
    else if (step.kind === 'screen') return;
    else if (step.kind === 'pick') setStep({ kind: 'where', from: entry });
    else if (step.from.id !== entry.id) setStep({ kind: 'join', from: step.from, into: entry });
  };

  const busyTile = (entry: RunningEntry) => {
    const status = kitchenSummary(entry);
    const mins = minutesSince(entry.header.openedAt, now);
    const picked = from?.id === entry.id || into?.id === entry.id;
    return (
      <button
        key={entry.id}
        type="button"
        aria-label={`${runningLabel(entry.header)}, ${formatINR(entry.totalPaise)}, ${status.text}, ${waited(mins)}`}
        aria-pressed={picked}
        disabled={from?.id === entry.id || step.kind === 'screen'}
        onClick={() => {
          tapBusy(entry);
        }}
        className={cx(
          'flex min-h-22 flex-col justify-between rounded-md border-2 p-2.5 text-left',
          picked
            ? 'border-ink bg-ink text-canvas'
            : status.tone === 'success'
              ? 'border-success bg-success-soft active:bg-sunken'
              : 'border-accent bg-accent-soft active:bg-sunken',
        )}
      >
        <span className="flex w-full items-baseline justify-between gap-2">
          <span className="truncate text-md font-semibold">{entry.header.table}</span>
          <span className="num shrink-0 text-sm">{waited(mins)}</span>
        </span>
        <span className="flex w-full items-baseline justify-between gap-2">
          <span className="truncate text-sm">
            {entry.id === currentId ? 'On screen' : status.text}
          </span>
          <span className="num font-semibold">{formatINR(entry.totalPaise)}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-12 flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 basis-60 text-ink-2" aria-live="polite">
          {step.kind === 'open'
            ? `${String(seated.length)} busy. Tap a free table to start, or a busy one to open it.`
            : step.kind === 'pick'
              ? 'Which table is shifting?'
              : step.kind === 'screen'
                ? `Shift ${shiftScreen?.label ?? 'this bill'}: tap a free table.`
                : step.kind === 'where'
                  ? `Shift ${runningLabel(step.from.header)}: tap a free table to move there, or a busy one to join its bill.`
                  : `Put ${runningLabel(step.from.header)} on ${runningLabel(step.into.header)}’s bill? ${
                      step.from.cart.billDiscount
                        ? `${runningLabel(step.from.header)}’s discount comes off. `
                        : ''
                    }This can’t be undone.`}
        </p>
        <div className="flex gap-2">
          {step.kind === 'open' ? (
            <Button
              disabled={seated.length === 0}
              onClick={() => {
                setStep({ kind: 'pick' });
              }}
            >
              Shift or join
            </Button>
          ) : (
            <Button
              variant="ghost"
              onClick={() => {
                setStep({ kind: 'open' });
              }}
            >
              Cancel
            </Button>
          )}
          {step.kind === 'join' ? (
            <Button
              variant="accent"
              onClick={() => {
                onJoin(step.from, step.into);
                setStep({ kind: 'open' });
              }}
            >
              Join the bills
            </Button>
          ) : null}
        </div>
      </div>

      {areas.map((area) => (
        <section key={area} aria-label={area || 'Tables'}>
          {area || areas.length > 1 ? (
            <h3 className="mb-2 text-sm font-semibold text-ink-2">{area || 'Main'}</h3>
          ) : null}
          <div className={GRID}>
            {tables
              .filter((t) => t.area === area)
              .map((t) => {
                const here = seated.filter((e) => sameTable(e.header.table, t.name));
                return here.length > 0 ? (
                  here.map(busyTile)
                ) : (
                  <button
                    key={t.id}
                    type="button"
                    aria-label={`Table ${t.name}, free`}
                    disabled={step.kind === 'pick' || step.kind === 'join'}
                    onClick={() => {
                      tapFree(t.name);
                    }}
                    className="flex min-h-22 flex-col justify-between rounded-md border border-line-strong bg-surface p-2.5 text-left active:bg-sunken disabled:opacity-50"
                  >
                    <span className="truncate text-md font-semibold">{t.name}</span>
                    <span className="num text-sm text-ink-2">
                      {t.seats ? `Free · ${String(t.seats)} seats` : 'Free'}
                    </span>
                  </button>
                );
              })}
          </div>
        </section>
      ))}
      {unlisted.length > 0 ? (
        <section aria-label="Other tables">
          <h3 className="mb-2 text-sm font-semibold text-ink-2">Other tables</h3>
          <div className={GRID}>{unlisted.map(busyTile)}</div>
        </section>
      ) : null}
    </div>
  );
}

/** An order for a later day isn't sitting at the table yet. */
function isLater(entry: RunningEntry): boolean {
  return Boolean(entry.header.scheduledFor) && entry.kots.every((k) => k.cancelled);
}
