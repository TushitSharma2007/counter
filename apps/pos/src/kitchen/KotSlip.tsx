import { CHANNEL_LABEL, type Kot, type KotChange, type RunningOrderHeader } from '@repo/pos-core';
import { cx } from '@repo/ui';
import type { PaperWidth } from '../billing/print.ts';
import { ORDER_TYPE_LABEL } from './labels.ts';

const date = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'Asia/Kolkata',
});
const clock = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function Rule({ heavy = false }: { heavy?: boolean }) {
  return (
    <div
      className={cx(
        'my-[1.5mm] border-t border-receipt-ink',
        heavy ? 'border-solid border-t-2' : 'border-dashed',
      )}
    />
  );
}

/**
 * A kitchen ticket as printed on the thermal roll: KOT number and where the order goes at the
 * top, then what to make with big quantities. No prices. With `change`, a slip for items taken
 * off a ticket the kitchen already has. `duplicate` marks a slip printed again, so nothing is
 * made twice.
 */
export function KotSlip({
  kot,
  order,
  outletName,
  change,
  duplicate = false,
  width = 80,
}: {
  kot: Kot;
  order: Pick<RunningOrderHeader, 'orderType' | 'table' | 'channel' | 'channelOrderId'>;
  outletName: string;
  change?: KotChange;
  duplicate?: boolean;
  width?: PaperWidth;
}) {
  const at = new Date(change?.at ?? kot.createdAt);
  const items = kot.items.reduce((n, i) => n + i.qty, 0);
  return (
    <article
      aria-label={`KOT ${String(kot.seq)} slip`}
      className={cx(
        'bg-receipt text-receipt-ink',
        width === 58
          ? 'w-[58mm] p-[3mm] text-[11px] leading-[1.3]'
          : 'w-[80mm] p-[4mm] text-[12.5px] leading-[1.35]',
      )}
      style={{ fontFamily: 'var(--font-ui)' }}
    >
      <header className="text-center">
        <p className="font-bold tracking-[0.2em] uppercase">Kitchen order ticket</p>
        <p>{outletName}</p>
        {duplicate ? (
          <p className="mt-[1mm] border-2 border-receipt-ink py-[0.5mm] font-bold tracking-widest">
            DUPLICATE
          </p>
        ) : null}
      </header>
      <Rule heavy />

      <div className="flex items-end justify-between gap-2">
        <p className="num text-[2.2em] leading-none font-bold">KOT {kot.seq}</p>
        <p className="text-right font-bold uppercase">
          {order.channel ? CHANNEL_LABEL[order.channel] : ORDER_TYPE_LABEL[order.orderType]}
          {order.channel && order.channelOrderId ? (
            <span className="num block text-[1.6em] leading-tight">{order.channelOrderId}</span>
          ) : null}
          {order.table ? (
            <span className="block text-[1.6em] leading-tight normal-case">
              Table {order.table}
            </span>
          ) : null}
        </p>
      </div>
      <Rule />
      <div className="num flex justify-between gap-2">
        <span>{date.format(at)}</span>
        <span>{clock.format(at)}</span>
      </div>
      <div className="flex justify-between gap-2">
        <span>By {kot.createdBy.name}</span>
        <span>{kot.deviceCode}</span>
      </div>

      {change ? (
        <>
          <Rule heavy />
          <p className="text-center text-[1.3em] font-bold uppercase">
            {kot.cancelled ? 'Order cancelled' : 'Stop making'}
          </p>
          <Rule />
          {change.removed.map((r) => (
            <div key={r.key} className="flex justify-between gap-2 text-[1.2em] font-bold">
              <span className="line-through">{r.name}</span>
              <span className="num">{r.qty}</span>
            </div>
          ))}
          <Rule />
          <p>Reason: {change.reason}</p>
        </>
      ) : (
        <>
          <Rule heavy />
          <div className="flex justify-between gap-2 font-bold uppercase">
            <span>Item</span>
            <span>Qty</span>
          </div>
          <Rule />
          <ul>
            {kot.items.map((item) => {
              const extras = [item.variant?.name, ...item.modifiers.map((m) => m.name)].filter(
                Boolean,
              );
              return (
                <li key={item.key} className="py-[0.8mm]">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[1.2em] font-bold">{item.name}</span>
                    <span className="num text-[1.4em] leading-none font-bold">{item.qty}</span>
                  </div>
                  {extras.map((e) => (
                    <p key={e} className="pl-[3mm]">
                      + {e}
                    </p>
                  ))}
                  {item.note ? (
                    <p className="mt-[0.5mm] ml-[3mm] border border-receipt-ink px-[1mm] font-bold">
                      Note: {item.note}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Rule />
          <div className="flex justify-between gap-2 font-bold">
            <span>Total items</span>
            <span className="num">{items}</span>
          </div>
        </>
      )}
      <Rule heavy />
    </article>
  );
}
