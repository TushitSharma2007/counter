import { brand } from '@repo/config/brand';
import { Avatar, cx, Icon, SyncIndicator } from '@repo/ui';
import {
  Armchair,
  ChefHat,
  CupSoda,
  HandCoins,
  MoonStar,
  PauseCircle,
  ReceiptText,
  Search,
  Stamp,
  Truck,
  Wallet,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { SyncView } from '../billing/sync.ts';
import type { RefObject } from 'react';

export interface TopBarProps {
  outletName: string;
  deviceCode: string;
  sync: SyncView;
  /** Missing for a captain. */
  onOpenBills?: () => void;
  search: string;
  onSearch: (value: string) => void;
  onSearchEnter: () => void;
  searchRef: RefObject<HTMLInputElement | null>;
  heldCount: number;
  onOpenHeld: () => void;
  /** Orders not paid yet at this outlet (sent to the kitchen, saved, advance): the Kitchen board. */
  runningCount?: number;
  onOpenRunning?: () => void;
  /** The table map, at outlets with tables set up. */
  onOpenTables?: () => void;
  /** Cup counts and wasted cups, at outlets with cups set up. */
  onOpenCups?: () => void;
  /** Stock from the central store: dispatches to accept, and what is running low. */
  onOpenStockIn?: () => void;
  stockInCount?: number;
  stockRunningLow?: boolean;
  /** Counter tablets: the day's cash drawer. */
  onOpenDrawer?: () => void;
  /** Counter tablets: count the drawer and close the business day (it never closes by the clock). */
  onCloseDay?: () => void;
  /** Customers paying back what they owe. */
  onOpenDues?: () => void;
  /** Loyalty stamps waiting for the counter, where the business runs a card. */
  onOpenStamps?: () => void;
  stampsWaiting?: number;
  /** Settings of this device: the customer's screen, the paper. */
  onOpenCounter?: () => void;
  staff: { id: string; name: string; role: string };
  /** Lock on a shared tablet; Outlets on an owner's own phone. */
  endAction: { label: string; icon: LucideIcon; onClick: () => void };
}

/**
 * The bar's buttons: a small label under the icon, so a new cashier can tell Held from Dues from
 * Close day at a glance; on a very wide screen (1800px up) the label sits beside the icon. Phones show only the icon.
 */
const barButton =
  'relative flex h-12 min-w-11 shrink-0 flex-col items-center justify-center gap-1 rounded-md px-1.5 text-canvas/90 active:bg-canvas/10 min-[1800px]:h-11 min-[1800px]:flex-row min-[1800px]:gap-2 min-[1800px]:px-2.5';
const barLabel = 'text-[11px] leading-none font-medium whitespace-nowrap max-sm:hidden min-[1800px]:text-sm';

/** The dark bar across the top of every POS screen: where am I, find an item, who is signed in. */
export function TopBar({
  outletName,
  deviceCode,
  sync,
  onOpenBills,
  search,
  onSearch,
  onSearchEnter,
  searchRef,
  heldCount,
  onOpenHeld,
  runningCount = 0,
  onOpenRunning,
  onOpenTables,
  onOpenCups,
  onOpenStockIn,
  stockInCount = 0,
  stockRunningLow = false,
  onOpenDrawer,
  onCloseDay,
  onOpenDues,
  onOpenStamps,
  stampsWaiting = 0,
  onOpenCounter,
  staff,
  endAction,
}: TopBarProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-2 bg-ink px-3 py-2 text-canvas xl:h-16 xl:flex-nowrap xl:py-0">
      <div className="flex min-w-0 shrink-0 items-baseline gap-2 pr-1">
        <span className="shrink-0 font-display text-lg font-semibold">{brand.pos.name}</span>
        <span className="max-w-[11rem] truncate text-sm text-canvas/70 min-[1800px]:max-w-[16rem]">
          {outletName} · {deviceCode}
        </span>
      </div>

      <label className="order-last flex h-11 w-full items-center gap-2 rounded-md bg-canvas/10 px-3 focus-within:bg-canvas/15 xl:order-none xl:ml-1 xl:max-w-md xl:min-w-36 xl:flex-1">
        <Icon icon={Search} size={18} className="shrink-0 text-canvas/70" />
        <span className="sr-only">Search items by name or code</span>
        <input
          ref={searchRef}
          value={search}
          onChange={(event) => {
            onSearch(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') onSearchEnter();
            if (event.key === 'Escape') onSearch('');
          }}
          placeholder="Search item or code"
          className="h-full min-w-0 flex-1 bg-transparent text-base text-canvas outline-none placeholder:text-canvas/50"
          autoComplete="off"
          spellCheck={false}
        />
        {search ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              onSearch('');
            }}
            className="-mr-1 grid size-8 place-items-center rounded-sm text-canvas/70"
          >
            <Icon icon={X} size={16} />
          </button>
        ) : (
          <kbd className="hidden rounded-sm border border-canvas/25 px-1.5 text-xs text-canvas/60 lg:inline">
            /
          </kbd>
        )}
      </label>

      <div className="ml-auto flex items-center gap-0 max-sm:w-full max-sm:flex-wrap max-sm:justify-between sm:gap-1.5">
        <button
          type="button"
          onClick={sync.kick}
          aria-label="Sync now"
          className="hidden rounded-full sm:inline-flex"
        >
          <SyncIndicator
            state={sync.state}
            queued={sync.queued}
            className={cx(sync.state !== 'offline' && '!text-canvas/80')}
          />
        </button>
        {onOpenBills ? (
          <button
            type="button"
            onClick={onOpenBills}
            aria-label="Bills"
            className={barButton}
          >
            <Icon icon={ReceiptText} size={18} />
            <span className={barLabel}>Bills</span>
            {sync.failed > 0 ? (
              <span
                aria-label={`${sync.failed} need attention`}
                className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-danger px-1 text-xs font-semibold text-canvas"
              >
                {sync.failed}
              </span>
            ) : sync.queued > 0 ? (
              <span className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-warning px-1 text-xs font-semibold text-ink sm:hidden">
                {sync.queued}
              </span>
            ) : null}
          </button>
        ) : null}
        {onOpenTables ? (
          <button
            type="button"
            onClick={onOpenTables}
            aria-label="Tables"
            className={barButton}
          >
            <Icon icon={Armchair} size={18} />
            <span className={barLabel}>Tables</span>
          </button>
        ) : null}
        {onOpenCups ? (
          <button
            type="button"
            onClick={onOpenCups}
            aria-label="Cups"
            className={barButton}
          >
            <Icon icon={CupSoda} size={18} />
            <span className={barLabel}>Cups</span>
          </button>
        ) : null}
        {onOpenStockIn ? (
          <button
            type="button"
            onClick={onOpenStockIn}
            aria-label={
              stockInCount > 0
                ? `Stock in, ${String(stockInCount)} on the way`
                : 'Stock in, running low'
            }
            className={barButton}
          >
            <Icon icon={Truck} size={18} />
            <span className={barLabel}>Stock in</span>
            {stockInCount > 0 ? (
              <span className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-canvas px-1 text-xs font-semibold text-ink">
                {stockInCount}
              </span>
            ) : stockRunningLow ? (
              <span aria-hidden className="absolute top-1 right-1 size-2.5 rounded-full bg-warning min-[1800px]:static" />
            ) : null}
          </button>
        ) : null}
        {onOpenRunning ? (
          <button
            type="button"
            onClick={onOpenRunning}
            aria-label="Kitchen"
            className={barButton}
          >
            <Icon icon={ChefHat} size={18} />
            <span className={barLabel}>Kitchen</span>
            {runningCount > 0 ? (
              <span className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-canvas px-1 text-xs font-semibold text-ink">
                {runningCount}
              </span>
            ) : null}
          </button>
        ) : null}
        <button
          type="button"
          onClick={onOpenHeld}
          aria-label="Held"
          className={barButton}
        >
          <Icon icon={PauseCircle} size={18} />
          <span className={barLabel}>Held</span>
          {heldCount > 0 ? (
            <span className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-canvas px-1 text-xs font-semibold text-ink">
              {heldCount}
            </span>
          ) : null}
        </button>
        {onOpenStamps ? (
          <button
            type="button"
            onClick={onOpenStamps}
            aria-label={
              stampsWaiting > 0
                ? `Loyalty stamps, ${String(stampsWaiting)} waiting`
                : 'Loyalty stamps'
            }
            className={cx(
              barButton,
              // Phones have no room to spare: there it shows only when someone is waiting.
              stampsWaiting === 0 && 'max-sm:hidden',
            )}
          >
            <Icon icon={Stamp} size={18} />
            <span className={barLabel}>Stamps</span>
            {stampsWaiting > 0 ? (
              <span className="num absolute -top-1 right-0 grid h-5 min-w-5 place-items-center rounded-full min-[1800px]:static bg-accent px-1 text-xs font-semibold text-on-accent">
                {stampsWaiting}
              </span>
            ) : null}
          </button>
        ) : null}
        {onOpenDues ? (
          <button
            type="button"
            onClick={onOpenDues}
            aria-label="Customer dues"
            className={barButton}
          >
            <Icon icon={HandCoins} size={18} />
            <span className={barLabel}>Dues</span>
          </button>
        ) : null}
        {onOpenDrawer ? (
          <button
            type="button"
            onClick={onOpenDrawer}
            aria-label="Cash drawer"
            className={barButton}
          >
            <Icon icon={Wallet} size={18} />
            <span className={barLabel}>Drawer</span>
          </button>
        ) : null}
        {onCloseDay ? (
          <button
            type="button"
            onClick={onCloseDay}
            aria-label="Close the day"
            className={barButton}
          >
            <Icon icon={MoonStar} size={18} />
            <span className={barLabel}>Close day</span>
          </button>
        ) : null}
        <div className="flex items-center gap-2 border-l border-canvas/15 pl-1 sm:pl-3">
          <button
            type="button"
            onClick={onOpenCounter}
            disabled={!onOpenCounter}
            aria-label="This counter"
            className="flex h-12 items-center gap-2 rounded-md px-1 text-left active:bg-canvas/10 max-sm:hidden"
          >
            <Avatar name={staff.name} id={staff.id} size={32} />
            <span className="hidden leading-tight lg:block">
              <span className="block max-w-[8.5rem] truncate text-sm font-medium whitespace-nowrap">{staff.name}</span>
              <span className="block text-xs whitespace-nowrap text-canvas/60 capitalize">{staff.role}</span>
            </span>
          </button>
          <button
            type="button"
            onClick={endAction.onClick}
            aria-label={endAction.label}
            className="flex sm:ml-1 h-11 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={endAction.icon} size={18} />
            <span className="max-sm:hidden">{endAction.label}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
