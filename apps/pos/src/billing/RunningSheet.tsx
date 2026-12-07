import { minutesSince } from '@repo/pos-core';
import { PriceTag, Sheet, SheetContent, StatusPill, Switch } from '@repo/ui';
import { useState } from 'react';
import { runningLabel } from '../kitchen/labels.ts';
import { useNow } from '../lib/now.ts';
import { printsKots, setPrintsKots } from './print-kots.ts';
import type { RunningEntry } from './running.ts';

function kitchenSummary(entry: RunningEntry): {
  text: string;
  tone: 'success' | 'warning' | 'neutral';
} {
  const live = entry.kots.filter((k) => !k.cancelled);
  if (live.length === 0) return { text: 'Nothing sent', tone: 'neutral' };
  if (live.every((k) => k.kitchenStatus === 'served')) return { text: 'Served', tone: 'success' };
  if (live.every((k) => k.kitchenStatus === 'ready' || k.kitchenStatus === 'served')) {
    return { text: 'Ready', tone: 'success' };
  }
  if (live.some((k) => k.kitchenStatus === 'preparing')) {
    return { text: 'Preparing', tone: 'warning' };
  }
  return { text: 'Sent', tone: 'neutral' };
}

/** Orders sent to the kitchen and not paid yet, at this outlet, from every counter. */
export function RunningSheet({
  open,
  entries,
  currentId,
  deviceId,
  onClose,
  onResume,
}: {
  open: boolean;
  entries: RunningEntry[];
  currentId: string | undefined;
  deviceId: string;
  onClose: () => void;
  onResume: (entry: RunningEntry) => void;
}) {
  const [printing, setPrinting] = useState(printsKots);
  const now = useNow();
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Running orders"
        description="Sent to the kitchen, not paid yet. Tap one to add items or take payment."
        footer={
          <Switch
            checked={printing}
            onChange={(on) => {
              setPrinting(on);
              setPrintsKots(on);
            }}
            label="Print KOTs on this device"
            text={
              printing
                ? 'A slip prints for every KOT sent from here'
                : 'KOTs show on the live view only'
            }
          />
        }
      >
        {entries.length === 0 ? (
          <p className="py-8 text-ink-2">
            No running orders. Add items and tap KOT to send them to the kitchen.
          </p>
        ) : (
          <ul>
            {entries.map((entry) => {
              const status = kitchenSummary(entry);
              const live = entry.kots.filter((k) => !k.cancelled);
              const mins = minutesSince(entry.header.openedAt, now);
              return (
                <li key={entry.id} className="border-b border-line last:border-0">
                  <button
                    type="button"
                    disabled={entry.id === currentId}
                    onClick={() => {
                      onResume(entry);
                    }}
                    className="flex w-full items-center gap-3 py-3 text-left active:bg-sunken disabled:opacity-60"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 font-semibold">
                        {runningLabel(entry.header)}
                        <StatusPill tone={status.tone} className="!h-6">
                          {status.text}
                        </StatusPill>
                        {entry.id === currentId ? (
                          <span className="text-sm font-normal text-ink-2">On screen</span>
                        ) : null}
                      </p>
                      <p className="truncate text-sm text-ink-2">
                        {entry.cart.lines.map((l) => `${String(l.qty)} × ${l.name}`).join(', ')}
                      </p>
                      <p className="text-sm text-ink-2">
                        <span className="num">
                          {live.map((k) => `KOT ${String(k.seq)}`).join(', ') || 'No KOT'}
                        </span>
                        {' · '}
                        <span className="num">{mins}</span> min
                        {entry.header.deviceId === deviceId
                          ? ''
                          : ` · opened on ${live[0]?.deviceCode ?? 'another counter'}`}
                      </p>
                    </div>
                    <PriceTag paise={entry.totalPaise} />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </SheetContent>
    </Sheet>
  );
}
