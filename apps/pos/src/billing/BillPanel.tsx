import type { CustomerGlance } from '@repo/db';
import {
  CHANNEL_LABEL,
  discountAmount,
  hasSent,
  unsentItems,
  type BillTotals,
  type Cart,
  type CartAction,
  type Channel,
} from '@repo/pos-core';
import { Button, cx, formatINR, Icon, PriceTag, Segmented } from '@repo/ui';
import {
  Armchair,
  Bike,
  CalendarClock,
  ChefHat,
  Minus,
  PauseCircle,
  Percent,
  Phone,
  Plus,
  Printer,
  ReceiptText,
} from 'lucide-react';
import { ORDER_TYPES, PAYMENT_MODES } from './options.ts';
import type { ReactNode } from 'react';
import type { PayChoice } from './PayDialog.tsx';

/** The bill's payment row: every way a bill is usually paid, one tap each. */
const PANEL_CHOICES: { value: PayChoice; label: ReactNode }[] = [
  ...PAYMENT_MODES,
  {
    value: 'cashupi',
    // A narrow bill panel wraps it onto two lines rather than cutting it off.
    label: <span className="text-sm leading-tight whitespace-normal">Cash + UPI</span>,
  },
  { value: 'due', label: <span className="text-sm leading-tight whitespace-normal">On due</span> },
];

const visitDay = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});

export interface BillPanelProps {
  cart: Cart;
  dispatch: (action: CartAction) => void;
  totals: BillTotals;
  count: number;
  /** Missing for a captain, who takes orders but no money. */
  onPay?: () => void;
  onHold: () => void;
  /** Tap an item on the bill: note, discount, remove. */
  onLineOptions: (key: string) => void;
  onDiscount?: () => void;
  /** Who the typed number is, when they've been before (online only). */
  customer?: CustomerGlance | null;
  /** The customer on the bill owes from bills on due: shown with Clear due. */
  owes?: { paise: number; onClear: () => void } | undefined;
  /** The payment row's choice, when it is more than the cart's own mode (Cash + UPI, On due). */
  payChoice?: PayChoice;
  onPayChoice?: (choice: PayChoice) => void;
  /** Off inside the phone sheet, which already has a title. */
  showTitle?: boolean;
  /** "New bill", or the running order on screen ("Table 4 · KOT 3"). */
  title?: string;
  /** With kitchen tickets on at this outlet. */
  kitchen?: {
    /** Send what's new on the bill to the kitchen, with or without a printed slip. */
    onSend: (print: boolean) => void;
    /** Sent items come off only through the kitchen ticket, with a reason. */
    onTakeOff: (key: string) => void;
    /** This device has a KOT printer (on unless switched off under Running). */
    printer: boolean;
    /** The order on screen has KOTs: print them again. */
    onReprint?: () => void;
  };
  /** Print the bill as it stands, before payment, when the customer asks for it. */
  onPrintBill?: () => void;
  /** A running or advance order is on screen: it is cancelled (with a reason), not cleared. */
  onCancelOrder?: () => void;
  /** Save the bill as an advance order for a later day. */
  onAdvance?: () => void;
  /** Pick the table from the map, at outlets with tables set up. */
  onPickTable?: () => void;
  /** A bill with a table: shift it to another table. */
  onShiftTable?: () => void;
  /** Delivery platforms switched on at this outlet, and what to do when one is picked (or none). */
  platforms?: { on: Channel[]; onPick: (channel: Channel | null) => void };
  /** About the order on screen, e.g. "Collect Wed 9 Dec, 5:00 pm · ₹500 advance paid". */
  orderNote?: string;
  className?: string;
}

/** Hold, Discount and Bill: icon over a small label, one width on every screen, so Pay always fits. */
const SMALL = 'w-15 shrink-0 flex-col !gap-0.5 !px-0 !text-xs';

/** The bill being built: who it's for, what's on it, what it comes to, how they're paying. */
export function BillPanel({
  cart,
  dispatch,
  totals,
  count,
  onPay,
  onHold,
  onLineOptions,
  onDiscount,
  customer,
  owes,
  payChoice,
  onPayChoice,
  showTitle = true,
  title = 'New bill',
  kitchen,
  onPrintBill,
  onCancelOrder,
  onAdvance,
  onPickTable,
  onShiftTable,
  platforms,
  orderNote,
  className,
}: BillPanelProps) {
  const empty = cart.lines.length === 0;
  const running = hasSent(cart);
  const unsent = kitchen ? unsentItems(cart).length : 0;
  const gst = totals.cgstPaise + totals.sgstPaise;
  const platform = cart.channel ? CHANNEL_LABEL[cart.channel] : null;
  // The kitchen has it at these prices, under this name: it can't change hands any more.
  const settled = running || cart.orderId !== undefined;
  const offered = platforms && platforms.on.length > 0 && cart.orderType === 'delivery' && !settled;

  return (
    <aside aria-label="Bill" className={cx('flex min-h-0 flex-col bg-surface', className)}>
      <div className="flex flex-col gap-3 border-b border-line px-4 pt-3 pb-3">
        <div className={cx('flex items-center justify-between', !showTitle && empty && 'hidden')}>
          {showTitle ? <h2 className="text-md font-semibold">{title}</h2> : <span />}
          <div className="flex items-center gap-1">
            {onAdvance && !empty && !cart.orderId && !platform ? (
              <button
                type="button"
                onClick={onAdvance}
                className="flex h-9 items-center gap-1.5 rounded-md px-2 text-sm font-medium text-ink-2 active:bg-sunken"
              >
                <Icon icon={CalendarClock} size={16} />
                Advance order
              </button>
            ) : null}
            {(running || cart.orderId) && onCancelOrder ? (
              <button
                type="button"
                onClick={onCancelOrder}
                className="h-9 rounded-md px-2 text-sm font-medium text-danger active:bg-danger-soft"
              >
                Cancel order
              </button>
            ) : !empty ? (
              <button
                type="button"
                onClick={() => {
                  dispatch({ type: 'clear' });
                }}
                className="h-9 rounded-md px-2 text-sm font-medium text-danger active:bg-danger-soft"
              >
                Clear bill
              </button>
            ) : null}
          </div>
        </div>
        {orderNote ? <p className="-mt-1 text-sm text-ink-2">{orderNote}</p> : null}
        {platform && settled ? null : (
          <Segmented
            label="Order type"
            value={cart.orderType}
            options={ORDER_TYPES}
            onChange={(value) => {
              if (cart.channel && value !== 'delivery') platforms?.onPick(null);
              dispatch({ type: 'orderType', value });
            }}
          />
        )}
        {offered ? (
          <Segmented<Channel | 'own'>
            label="Delivery from"
            value={cart.channel ?? 'own'}
            options={[
              { value: 'own', label: 'Our own' },
              ...platforms.on.map((c) => ({ value: c, label: CHANNEL_LABEL[c] })),
            ]}
            onChange={(value) => {
              platforms.onPick(value === 'own' ? null : value);
            }}
          />
        ) : null}
        {platform ? (
          <label className="flex h-12 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
            <Icon icon={Bike} size={18} className="shrink-0 text-ink-2" />
            <span className="text-sm whitespace-nowrap text-ink-2">{platform} order ID</span>
            <input
              value={cart.channelOrderId ?? ''}
              onChange={(event) => {
                dispatch({ type: 'channelOrderId', value: event.target.value });
              }}
              inputMode="numeric"
              placeholder="e.g. 4821"
              className="num h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
            />
          </label>
        ) : (
          <label className="flex h-12 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
            <Icon icon={Phone} size={18} className="shrink-0 text-ink-2" />
            <span className="text-sm text-ink-2">+91</span>
            <span className="sr-only">Loyalty or customer phone number</span>
            <input
              value={cart.customerPhone}
              onChange={(event) => {
                dispatch({ type: 'customerPhone', value: event.target.value });
              }}
              inputMode="numeric"
              placeholder="Loyalty / customer number"
              className="num h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
            />
          </label>
        )}
        {cart.customerPhone.length === 10 && customer && customer.visits > 0 ? (
          <p className="-mt-1 text-sm text-ink-2">
            <span className="font-semibold text-ink">{customer.name ?? 'Returning customer'}</span>
            {' · '}
            {customer.visits} {customer.visits === 1 ? 'visit' : 'visits'}
            {customer.lastVisit
              ? ` · last ${visitDay.format(new Date(`${customer.lastVisit}T00:00:00Z`))}`
              : ''}
          </p>
        ) : cart.customerPhone.length === 10 && customer ? (
          <p className="-mt-1 text-sm text-ink-2">New customer</p>
        ) : null}
        {owes && owes.paise > 0 ? (
          <div className="flex items-center justify-between gap-3 rounded-md bg-danger-soft px-3 py-1.5">
            <span className="text-sm">
              Owes <span className="num font-semibold text-danger">{formatINR(owes.paise)}</span>{' '}
              from bills on due
            </span>
            <Button variant="secondary" onClick={owes.onClear}>
              Clear due
            </Button>
          </div>
        ) : null}
        {cart.orderType === 'dine_in' ? (
          <div className="flex gap-2">
            <label className="flex h-12 min-w-0 flex-1 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent">
              <Icon icon={Armchair} size={18} className="shrink-0 text-ink-2" />
              <span className="text-sm text-ink-2">Table</span>
              <input
                value={cart.table}
                onChange={(event) => {
                  dispatch({ type: 'table', value: event.target.value });
                }}
                placeholder="e.g. 4"
                maxLength={20}
                className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-ink-3"
              />
            </label>
            {onShiftTable && cart.table.trim() ? (
              <Button onClick={onShiftTable} aria-label="Shift table">
                Shift
              </Button>
            ) : onPickTable ? (
              <Button onClick={onPickTable} aria-label="Pick a table">
                Pick
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="grid grid-cols-[1fr_auto_4.5rem] gap-3 border-b border-line px-4 py-2 text-xs font-medium tracking-wide text-ink-2 uppercase">
        <span>Item</span>
        <span className="w-[8.5rem] text-center">Qty</span>
        <span className="text-right">Amount</span>
      </div>

      <ul className="min-h-0 flex-1 overflow-y-auto">
        {empty ? (
          <li className="flex flex-col items-center gap-2 px-6 py-12 text-center text-ink-2">
            <Icon icon={ReceiptText} size={28} className="text-ink-3" />
            <p>No items yet. Tap an item to start the bill.</p>
          </li>
        ) : null}
        {cart.lines.map((line) => {
          const detail = [line.variant?.name, ...line.modifiers.map((m) => m.name)]
            .filter(Boolean)
            .join(' · ');
          const off = line.discount ? discountAmount(line.discount, line.unitPaise * line.qty) : 0;
          const sent = cart.sent?.[line.key] ?? 0;
          const atSent = sent > 0 && line.qty <= sent;
          return (
            <li
              key={line.key}
              className="grid grid-cols-[1fr_auto_4.5rem] items-center gap-3 border-b border-line px-4 py-2"
            >
              <button
                type="button"
                aria-label={`Options for ${line.name}`}
                onClick={() => {
                  onLineOptions(line.key);
                }}
                className="-my-2 min-w-0 self-stretch py-2 text-left"
              >
                <p className="truncate text-[15px] font-semibold">{line.name}</p>
                <p className="truncate text-sm text-ink-2">
                  {detail}
                  {line.qty > 1 ? `${detail ? ' · ' : ''}${formatINR(line.unitPaise)} each` : ''}
                </p>
                {line.note ? <p className="truncate text-sm text-ink">Note: {line.note}</p> : null}
                {sent > 0 ? (
                  <p className="flex items-center gap-1 text-sm text-ink-2">
                    <Icon icon={ChefHat} size={14} />
                    <span className="num">{sent}</span> sent
                    {line.qty > sent ? (
                      <span className="num font-semibold text-accent">
                        {' '}
                        · {line.qty - sent} new
                      </span>
                    ) : null}
                  </p>
                ) : null}
                {off > 0 ? (
                  <p className="num text-sm text-success">
                    −{formatINR(off, { decimals: 'auto' })} off
                  </p>
                ) : null}
              </button>
              <div className="flex w-[8.5rem] items-center justify-between">
                <button
                  type="button"
                  aria-label={
                    atSent ? `Take ${line.name} off the kitchen ticket` : `One less ${line.name}`
                  }
                  onClick={() => {
                    if (atSent && kitchen) kitchen.onTakeOff(line.key);
                    else dispatch({ type: 'decrement', key: line.key });
                  }}
                  className="grid size-12 place-items-center rounded-md border border-line-strong active:bg-sunken"
                >
                  <Icon icon={Minus} size={18} />
                </button>
                <span className="num w-8 text-center text-md font-semibold">{line.qty}</span>
                <button
                  type="button"
                  aria-label={`One more ${line.name}`}
                  onClick={() => {
                    dispatch({ type: 'increment', key: line.key });
                  }}
                  className="grid size-12 place-items-center rounded-md border border-line-strong active:bg-sunken"
                >
                  <Icon icon={Plus} size={18} />
                </button>
              </div>
              <PriceTag paise={line.unitPaise * line.qty} className="justify-end" />
            </li>
          );
        })}
      </ul>

      <div className="border-t border-line-strong px-4 pt-3 pb-4">
        <dl className="flex flex-col gap-1 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">
              Items <span className="num">({count})</span>
            </dt>
            <dd className="num">{formatINR(totals.itemTotalPaise, { decimals: 'always' })}</dd>
          </div>
          {totals.discountPaise > 0 ? (
            <div className="flex justify-between">
              <dt className="text-ink-2">
                Discount
                {cart.billDiscount ? ` (${cart.billDiscount.reason})` : ''}
              </dt>
              <dd className="num text-success">
                −{formatINR(totals.discountPaise, { decimals: 'always' })}
              </dd>
            </div>
          ) : null}
          {gst > 0 ? (
            <div className="flex justify-between">
              <dt className="text-ink-2">Includes GST (CGST + SGST)</dt>
              <dd className="num text-ink-2">{formatINR(gst, { decimals: 'always' })}</dd>
            </div>
          ) : null}
          {platform && !empty ? (
            <p className="text-ink-2">{platform} prices. They add and pay the GST.</p>
          ) : null}
          {totals.roundOffPaise !== 0 ? (
            <div className="flex justify-between">
              <dt className="text-ink-2">Round off</dt>
              <dd className="num text-ink-2">
                {totals.roundOffPaise > 0 ? '+' : '−'}
                {formatINR(Math.abs(totals.roundOffPaise), { decimals: 'always' })}
              </dd>
            </div>
          ) : null}
          <div className="mt-1 flex items-baseline justify-between border-t border-line pt-2">
            <dt className="text-base font-semibold">Total</dt>
            <dd>
              <PriceTag
                paise={totals.totalPaise}
                size="lg"
                className="!text-[28px] font-semibold"
              />
            </dd>
          </div>
        </dl>

        {onPay && !platform ? (
          <Segmented
            label="Payment mode"
            className="mt-3"
            value={payChoice ?? (cart.paymentMode === 'split' ? 'cash' : cart.paymentMode)}
            options={onPayChoice ? PANEL_CHOICES : PAYMENT_MODES}
            onChange={(value) => {
              if (onPayChoice) onPayChoice(value);
              else if (value !== 'cashupi' && value !== 'due' && value !== 'split')
                dispatch({ type: 'paymentMode', value });
            }}
          />
        ) : null}

        {kitchen ? (
          <div className="mt-3 flex gap-2">
            <Button
              size="lg"
              disabled={unsent === 0}
              onClick={() => {
                kitchen.onSend(false);
              }}
              className="flex-1 px-3"
              aria-label="Send KOT"
            >
              <Icon icon={ChefHat} size={18} />
              KOT
            </Button>
            {kitchen.printer && (unsent > 0 || !kitchen.onReprint) ? (
              <Button
                size="lg"
                disabled={unsent === 0}
                onClick={() => {
                  kitchen.onSend(true);
                }}
                className="flex-1 px-3 whitespace-nowrap"
              >
                <Icon icon={Printer} size={18} />
                KOT &amp; Print
              </Button>
            ) : kitchen.printer && kitchen.onReprint ? (
              <Button
                size="lg"
                onClick={kitchen.onReprint}
                className="flex-1 px-3 whitespace-nowrap"
              >
                <Icon icon={Printer} size={18} />
                Reprint KOT
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className={cx('flex gap-2', kitchen ? 'mt-2' : 'mt-3')}>
          <Button size="lg" disabled={empty} onClick={onHold} className={SMALL} aria-label="Hold">
            <Icon icon={PauseCircle} size={18} />
            <span>Hold</span>
          </Button>

          {onDiscount ? (
            <Button
              size="lg"
              disabled={empty}
              onClick={onDiscount}
              className={cx(SMALL, cart.billDiscount && 'border-success text-success')}
              aria-label="Discount"
            >
              <Icon icon={Percent} size={18} />
              <span>Discount</span>
            </Button>
          ) : null}
          {onPrintBill ? (
            <Button
              size="lg"
              disabled={empty}
              onClick={onPrintBill}
              className={SMALL}
              aria-label="Print bill"
            >
              <Icon icon={Printer} size={18} />
              <span>Bill</span>
            </Button>
          ) : null}
          {onPay ? (
            <Button
              variant="accent"
              size="lg"
              disabled={empty}
              onClick={onPay}
              className="min-w-0 flex-1 !px-2 text-lg whitespace-nowrap"
            >
              {platform ? 'Save' : 'Pay'} {formatINR(totals.totalPaise)}
            </Button>
          ) : null}
        </div>
      </div>
    </aside>
  );
}
