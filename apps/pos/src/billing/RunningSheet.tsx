import { minutesSince } from '@repo/pos-core';
import { cx, formatINR, Icon, PriceTag, Segmented, StatusPill, Switch } from '@repo/ui';
import { ChefHat, Printer, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { runningLabel, waited } from '../kitchen/labels.ts';
import { useNow } from '../lib/now.ts';
import { collectAt } from './collect-at.ts';
import { kitchenSummary } from './kitchen-summary.ts';
import type { RunningEntry } from './running.ts';

type Tab = 'kitchen' | 'ready' | 'advance';

const TAB_TITLE: Record<Tab, string> = {
  kitchen: 'In kitchen',
  ready: 'Ready',
  advance: 'Advance orders',
};

/** Orders for a later day, nothing in the kitchen yet. */
const isAdvance = (e: RunningEntry) =>
  Boolean(e.header.scheduledFor) && e.kots.every((k) => k.cancelled);

function tabOf(e: RunningEntry): Tab {
  if (isAdvance(e)) return 'advance';
  const status = kitchenSummary(e).text;
  return status === 'Ready' || status === 'Served' ? 'ready' : 'kitchen';
}

/**
 * The counter's Kitchen: every order not paid yet at this outlet, from every counter, laid out
 * like the kitchen screen (a card per order, with how far the kitchen is). Tap one to add items or
 * take payment; print its KOTs again; switch the KOT printer on this device.
 */
export function RunningSheet(props: RunningSheetProps) {
  return props.open ? <Board {...props} /> : null;
}

interface RunningSheetProps {
  open: boolean;
  entries: RunningEntry[];
  currentId: string | undefined;
  deviceId: string;
  outletName: string;
  onClose: () => void;
  onResume: (entry: RunningEntry) => void;
  /** The full kitchen screen, where tickets are moved along (outlets with KOTs on). */
  onOpenKitchenScreen?: () => void;
  /** This device has a KOT printer. */
  printing: boolean;
  onPrintingChange: (on: boolean) => void;
  /** KOTs sent from other devices (a captain's phone) print here too. */
  printingOthers: boolean;
  onPrintingOthersChange: (on: boolean) => void;
  /** Print an order's KOTs again (a lost or spoilt slip). */
  onPrintKots: (entry: RunningEntry) => void;
}

function Board({
  entries,
  currentId,
  deviceId,
  outletName,
  onClose,
  onResume,
  onOpenKitchenScreen,
  printing,
  onPrintingChange,
  printingOthers,
  onPrintingOthersChange,
  onPrintKots,
}: RunningSheetProps) {
  const now = useNow();
  const [picked, setPicked] = useState<Tab>();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const of = (t: Tab) => entries.filter((e) => tabOf(e) === t);
  // Opens on the first tab with something in it.
  const tab: Tab =
    picked ?? (['kitchen', 'ready', 'advance'] as const).find((t) => of(t).length > 0) ?? 'kitchen';
  const shown = of(tab).sort((a, b) =>
    tab === 'advance'
      ? (a.header.scheduledFor ?? '').localeCompare(b.header.scheduledFor ?? '')
      : a.header.openedAt.localeCompare(b.header.openedAt),
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Kitchen"
      data-theme="dark"
      className="fixed inset-0 z-40 flex flex-col overflow-hidden bg-canvas text-ink"
    >
      <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 border-b border-line px-3 py-2 md:h-16 md:flex-nowrap md:py-0">
        <div className="flex min-w-0 items-baseline gap-2 pr-1">
          <h2 className="font-display text-lg font-semibold">Kitchen</h2>
          <span className="truncate text-sm text-ink-2">{outletName}</span>
        </div>
        <Segmented
          label="Show"
          value={tab}
          onChange={setPicked}
          className="order-last w-full md:order-none md:ml-4 md:w-auto"
          options={(['kitchen', 'ready', 'advance'] as const).map((t) => ({
            value: t,
            label: `${t === 'advance' ? 'Advance' : TAB_TITLE[t]} ${String(of(t).length)}`,
          }))}
        />
        <div className="ml-auto flex items-center gap-1.5">
          {onOpenKitchenScreen ? (
            <button
              type="button"
              onClick={onOpenKitchenScreen}
              className="flex h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 active:bg-sunken"
            >
              <Icon icon={ChefHat} size={18} />
              <span>Kitchen screen</span>
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 items-center gap-2 rounded-md px-3 text-sm font-medium text-ink-2 active:bg-sunken"
          >
            <Icon icon={X} size={18} />
            <span className="hidden sm:inline">Back to billing</span>
          </button>
        </div>
      </header>
      <div className="flex shrink-0 flex-wrap items-center gap-x-6 border-b border-line px-3">
        <Switch
          checked={printing}
          onChange={onPrintingChange}
          label="KOT printer on this device"
          text={printing ? 'KOT & Print prints a slip' : 'No printer: KOTs go to the screen only'}
        />
        {printing ? (
          <Switch
            checked={printingOthers}
            onChange={onPrintingOthersChange}
            label="Print KOTs from other devices here"
            text="Captains’ phones and other counters print here too"
          />
        ) : null}
      </div>

      <main className="min-h-0 flex-1 overflow-y-auto px-3 pt-3 pb-6">
        <section aria-label={TAB_TITLE[tab]}>
          {shown.length === 0 ? (
            <p className="py-16 text-center text-ink-2">
              {tab === 'kitchen'
                ? 'Nothing in the kitchen. Send items with KOT, and the order waits here until it’s paid.'
                : tab === 'ready'
                  ? 'Nothing ready and waiting for payment.'
                  : 'No advance orders. Save one for a later day from the bill.'}
            </p>
          ) : (
            <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
              {shown.map((entry) => (
                <OrderCard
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
          )}
        </section>
      </main>
    </div>
  );
}

function OrderCard({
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
  const cooking = status.text === 'Sent' || status.text === 'Preparing';
  const kots = live.map((k) => `KOT ${String(k.seq)}`).join(', ');

  return (
    <li
      className={cx(
        'flex flex-col rounded-lg border bg-surface',
        current
          ? 'border-accent'
          : cooking && mins >= 20
            ? 'border-danger'
            : cooking && mins >= 10
              ? 'border-warning'
              : 'border-line-strong',
      )}
    >
      <button
        type="button"
        disabled={current}
        onClick={() => {
          onResume(entry);
        }}
        className="flex flex-1 flex-col gap-2 px-4 pt-3 pb-3 text-left active:bg-sunken disabled:opacity-70"
      >
        <span className="flex w-full items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate font-display text-[24px] leading-tight font-semibold">
              {runningLabel(entry.header)}
            </span>
            {who ? <span className="block truncate text-sm text-ink-2">{who}</span> : null}
          </span>
          <StatusPill tone={status.tone} className="!h-6 shrink-0">
            {status.text}
          </StatusPill>
        </span>
        <span className="num text-sm text-ink-2">
          {entry.header.scheduledFor ? (
            <>Collect {collectAt.format(new Date(entry.header.scheduledFor))}</>
          ) : (
            <>
              {kots || 'No KOT'} · {waited(mins)}
            </>
          )}
          {entry.advancePaise > 0 ? ` · ${formatINR(entry.advancePaise)} advance paid` : ''}
          {entry.header.deviceId === deviceId
            ? ''
            : ` · opened on ${live[0]?.deviceCode ?? 'another counter'}`}
        </span>
        <span className="flex flex-col border-t border-line pt-2">
          {entry.cart.lines.map((l) => (
            <span key={l.key} className="flex gap-2 text-md">
              <span className="num w-8 shrink-0 font-semibold">{l.qty} ×</span>
              <span className="min-w-0">
                {l.name}
                {l.variant ? <span className="text-ink-2"> · {l.variant.name}</span> : null}
              </span>
            </span>
          ))}
        </span>
        <span className="mt-auto flex items-center justify-between pt-1">
          <span className="text-sm font-medium text-ink-2">
            {current ? 'On screen' : 'Tap to open the bill'}
          </span>
          <PriceTag paise={entry.totalPaise} />
        </span>
      </button>
      {onPrint && live.length > 0 ? (
        <button
          type="button"
          onClick={() => {
            onPrint(entry);
          }}
          aria-label={`Print ${kots} again`}
          className="flex h-12 items-center justify-center gap-2 border-t border-line text-sm font-medium text-ink-2 active:bg-sunken"
        >
          <Icon icon={Printer} size={18} />
          Print {kots} again
        </button>
      ) : null}
    </li>
  );
}
