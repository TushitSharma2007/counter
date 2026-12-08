import { minutesSince } from '@repo/pos-core';
import { Button, formatINR, Icon, PriceTag, Sheet, SheetContent, StatusPill, Switch } from '@repo/ui';
import { Printer } from 'lucide-react';
import { runningLabel } from '../kitchen/labels.ts';
import { useNow } from '../lib/now.ts';
import { collectAt } from './collect-at.ts';
import type { RunningEntry } from './running.ts';

function kitchenSummary(entry: RunningEntry): {
  text: string;
  tone: 'success' | 'warning' | 'neutral';
} {
  const live = entry.kots.filter((k) => !k.cancelled);
  if (live.length === 0) {
    return entry.header.scheduledFor
      ? { text: 'Advance', tone: 'warning' }
      : { text: 'Nothing sent', tone: 'neutral' };
  }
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
  printing,
  onPrintingChange,
  onPrintKots,
}: {
  open: boolean;
  entries: RunningEntry[];
  currentId: string | undefined;
  deviceId: string;
  onClose: () => void;
  onResume: (entry: RunningEntry) => void;
  /** This device has a KOT printer. */
  printing: boolean;
  onPrintingChange: (on: boolean) => void;
  /** Print an order's KOTs again (a lost or spoilt slip). */
  onPrintKots: (entry: RunningEntry) => void;
}) {
  const now = useNow();
  // Orders for a later day (nothing in the kitchen yet) wait apart, soonest first.
  const isAdvance = (e: RunningEntry) =>
    Boolean(e.header.scheduledFor) && e.kots.every((k) => k.cancelled);
  const groups = [
    { title: 'In progress', entries: entries.filter((e) => !isAdvance(e)) },
    {
      title: 'Advance orders',
      entries: entries
        .filter(isAdvance)
        .sort((a, b) => (a.header.scheduledFor ?? '').localeCompare(b.header.scheduledFor ?? '')),
    },
  ];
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
        description="Not paid yet: sent to the kitchen, or for a later day. Tap one to add items or take payment."
        footer={
          <Switch
            checked={printing}
            onChange={onPrintingChange}
            label="KOT printer on this device"
            text={
              printing
                ? 'KOT & Print prints a slip; KOT sends without one'
                : 'No printer here: KOTs go to the live view only'
            }
          />
        }
      >
        {entries.length === 0 ? (
          <p className="py-8 text-ink-2">
            No running orders. Send items to the kitchen with KOT, or save an advance order for a
            later day.
          </p>
        ) : (
          <>
            {groups.map((group) =>
              group.entries.length === 0 ? null : (
                <section key={group.title} aria-label={group.title}>
                  {groups[1]?.entries.length ? (
                    <h3 className="pt-3 text-sm font-semibold text-ink-2">{group.title}</h3>
                  ) : null}
                  <ul>
                    {group.entries.map((entry) => (
                      <Row
                        key={entry.id}
                        entry={entry}
                        now={now}
                        deviceId={deviceId}
                        current={entry.id === currentId}
                        onResume={onResume}
                        {...(printing ? { onPrint: onPrintKots } : {})}
                      />
                    ))}
                  </ul>
                </section>
              ),
            )}
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

function Row({
  entry,
  now,
  deviceId,
  current,
  onResume,
  onPrint,
}: {
  entry: RunningEntry;
  now: number;
  deviceId: string;
  current: boolean;
  onResume: (entry: RunningEntry) => void;
  onPrint?: (entry: RunningEntry) => void;
}) {
  const status = kitchenSummary(entry);
  const live = entry.kots.filter((k) => !k.cancelled);
  const mins = minutesSince(entry.header.openedAt, now);
  const who = entry.header.customerName ?? entry.header.customerPhone;
  return (
    <li className="flex items-center gap-2 border-b border-line last:border-0">
      <button
        type="button"
        disabled={current}
        onClick={() => {
          onResume(entry);
        }}
        className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left active:bg-sunken disabled:opacity-60"
      >
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 font-semibold">
            {runningLabel(entry.header)}
            {who ? <span className="truncate font-normal">{who}</span> : null}
            <StatusPill tone={status.tone} className="!h-6">
              {status.text}
            </StatusPill>
            {current ? <span className="text-sm font-normal text-ink-2">On screen</span> : null}
          </p>
          <p className="truncate text-sm text-ink-2">
            {entry.cart.lines.map((l) => `${String(l.qty)} × ${l.name}`).join(', ')}
          </p>
          <p className="text-sm text-ink-2">
            {entry.header.scheduledFor ? (
              <>Collect {collectAt.format(new Date(entry.header.scheduledFor))}</>
            ) : (
              <>
                <span className="num">
                  {live.map((k) => `KOT ${String(k.seq)}`).join(', ') || 'No KOT'}
                </span>
                {' · '}
                <span className="num">{mins}</span> min
              </>
            )}
            {entry.advancePaise > 0 ? ` · ${formatINR(entry.advancePaise)} advance paid` : ''}
            {entry.header.deviceId === deviceId
              ? ''
              : ` · opened on ${live[0]?.deviceCode ?? 'another counter'}`}
          </p>
        </div>
        <PriceTag paise={entry.totalPaise} />
      </button>
      {onPrint && live.length > 0 ? (
        <Button
          variant="ghost"
          onClick={() => {
            onPrint(entry);
          }}
          className="h-12 w-12 shrink-0 px-0"
          aria-label={`Print ${live.map((k) => `KOT ${String(k.seq)}`).join(', ')} again`}
        >
          <Icon icon={Printer} size={18} />
        </Button>
      ) : null}
    </li>
  );
}
