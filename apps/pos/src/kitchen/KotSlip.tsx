import type { Kot, KotChange, RunningOrderHeader } from '@repo/pos-core';
import { ORDER_TYPE_LABEL } from './labels.ts';

const time = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

/**
 * A kitchen ticket as printed: big KOT number, where it's going, what to make. No prices. With
 * `change`, a slip for items taken off a ticket the kitchen already has.
 */
export function KotSlip({
  kot,
  order,
  outletName,
  change,
}: {
  kot: Kot;
  order: Pick<RunningOrderHeader, 'orderType' | 'table'>;
  outletName: string;
  change?: KotChange;
}) {
  const where = [ORDER_TYPE_LABEL[order.orderType], order.table ? `Table ${order.table}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <div className="flex flex-col gap-1 text-[13px] leading-snug">
      <div className="flex items-baseline justify-between">
        <span className="text-[22px] font-bold">KOT {kot.seq}</span>
        <span>{kot.deviceCode}</span>
      </div>
      <p className="text-[15px] font-bold">{where}</p>
      <p>
        {outletName} · {time.format(new Date(change?.at ?? kot.createdAt))} · {kot.createdBy.name}
      </p>
      {change ? (
        <>
          <p className="mt-1 border-y border-dashed py-1 text-[15px] font-bold">
            {kot.cancelled ? 'CANCELLED' : 'CHANGED'}: take off
          </p>
          {change.removed.map((r) => (
            <p key={r.key} className="text-[15px] font-bold">
              <span className="num">{r.qty}</span> × {r.name}
            </p>
          ))}
          <p>Why: {change.reason}</p>
        </>
      ) : (
        <ul className="mt-1 border-t border-dashed pt-1">
          {kot.items.map((item) => (
            <li key={item.key} className="py-0.5">
              <p className="text-[15px] font-bold">
                <span className="num">{item.qty}</span> × {item.name}
              </p>
              {item.variant || item.modifiers.length > 0 ? (
                <p className="pl-5">
                  {[item.variant?.name, ...item.modifiers.map((m) => m.name)]
                    .filter(Boolean)
                    .join(', ')}
                </p>
              ) : null}
              {item.note ? <p className="pl-5 font-bold">Note: {item.note}</p> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
