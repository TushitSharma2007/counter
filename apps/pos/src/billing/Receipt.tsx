import { CHANNEL_LABEL, channelLabel, computeBill, type OrderPayload } from '@repo/pos-core';
import { cx, formatINR } from '@repo/ui';
import type { PaperWidth } from './print.ts';
import { QrCode } from '@repo/ui/qr';
import { feedbackUrl, type ShopContext } from './share.ts';

const when = new Intl.DateTimeFormat('en-IN', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

const ORDER_TYPE: Record<OrderPayload['orderType'], string> = {
  counter: 'Counter',
  takeaway: 'Takeaway',
  dine_in: 'Dine-in',
  delivery: 'Delivery',
};

const PAID_BY: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  due: 'On due',
  advance: 'Advance',
  online: 'Online',
};

const money = (paise: number) => formatINR(paise, { decimals: 'always' });

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={cx('flex justify-between gap-2', strong && 'font-bold')}>
      <span>{label}</span>
      <span className="num">{value}</span>
    </div>
  );
}

/**
 * The bill as printed: tax invoice (regular GST), bill of supply (composition scheme), or a plain
 * bill (no GST registration, or Zomato and Swiggy, who pay the GST).
 */
export function Receipt({
  bill,
  context,
  voided,
  unpaid,
  width = 80,
}: {
  bill: OrderPayload;
  context: ShopContext;
  voided?: { reason: string };
  /** Printed before payment, when the customer asks: no bill number yet, not a tax invoice. */
  unpaid?: boolean;
  width?: PaperWidth;
}) {
  // Worked out again from the bill itself, so a reprint is always the same bill.
  const totals = computeBill(
    bill.lines.map((l) => ({ ...l, discountPaise: l.discountPaise ?? 0 })),
    bill.tax,
    bill.billDiscount?.discount,
  );
  const composition = bill.tax.gstScheme === 'composition';
  const taxed = bill.tax.gstScheme === 'regular';
  const platform = bill.channel ? CHANNEL_LABEL[bill.channel] : null;
  const cash = bill.payments.find((p) => p.tenderedPaise !== null);
  const change = cash?.tenderedPaise ? cash.tenderedPaise - cash.amountPaise : 0;
  const split = bill.payments.length > 1;
  const rate = voided || unpaid ? undefined : feedbackUrl(bill, context);
  const address = [context.outlet.address, context.outlet.city].filter(Boolean).join(', ');

  return (
    <article
      aria-label={unpaid ? 'Bill, not paid yet' : `Receipt ${bill.billNumber}`}
      className={cx(
        'bg-receipt text-receipt-ink',
        width === 58
          ? 'w-[58mm] p-[3mm] text-[10.5px] leading-[1.35]'
          : 'w-[80mm] p-[4mm] text-[12px] leading-[1.4]',
      )}
      style={{ fontFamily: 'var(--font-ui)' }}
    >
      <header className="text-center">
        <p className="text-[1.35em] font-bold">{context.org.name}</p>
        <p>{context.outlet.name}</p>
        {address ? <p>{address}</p> : null}
        {context.org.gstin ? <p className="num">GSTIN {context.org.gstin}</p> : null}
        <p className="mt-1 font-bold tracking-wide uppercase">
          {unpaid
            ? 'Bill · not paid yet'
            : composition
              ? 'Bill of supply'
              : taxed
                ? 'Tax invoice'
                : platform
                  ? 'Order bill'
                  : 'Bill'}
        </p>
        {voided ? (
          <p className="mt-1 border-2 border-receipt-ink py-0.5 text-[1.2em] font-bold">VOID</p>
        ) : null}
      </header>

      <div className="my-2 border-t border-dashed border-receipt-ink" />
      {unpaid ? null : <Row label="Bill" value={bill.billNumber} strong />}
      <p>
        {when.format(new Date(bill.createdAt))} · {ORDER_TYPE[bill.orderType]}
      </p>
      {platform ? <p className="font-bold">{channelLabel(bill)}</p> : null}
      {bill.table ? <p className="font-bold">Table {bill.table}</p> : null}
      <p>Billed by {bill.billedBy.name}</p>
      {bill.customerPhone ? (
        <p className="num">
          Customer {bill.customerName ? `${bill.customerName}, ` : ''}+91 {bill.customerPhone}
        </p>
      ) : null}

      <div className="my-2 border-t border-dashed border-receipt-ink" />
      <div className="flex justify-between font-bold">
        <span>Item</span>
        <span>Amount</span>
      </div>
      {bill.lines.map((line) => {
        const detail = [line.variantName, ...line.modifiers.map((m) => m.name)]
          .filter(Boolean)
          .join(', ');
        return (
          <div key={line.id} className="mt-1">
            <div className="flex justify-between gap-2">
              <span>
                {line.name}
                {line.qty > 1 ? ` × ${line.qty}` : ''}
              </span>
              <span className="num">{money(line.lineTotalPaise)}</span>
            </div>
            {detail || line.qty > 1 ? (
              <p className="pl-2 text-[0.9em]">
                {detail}
                {line.qty > 1 ? `${detail ? ' · ' : ''}${money(line.unitPaise)} each` : ''}
              </p>
            ) : null}
            {line.note ? <p className="pl-2 text-[0.9em]">Note: {line.note}</p> : null}
            {line.discountPaise ? (
              <div className="flex justify-between gap-2 pl-2 text-[0.9em]">
                <span>Item discount</span>
                <span className="num">−{money(line.discountPaise)}</span>
              </div>
            ) : null}
          </div>
        );
      })}

      <div className="my-2 border-t border-dashed border-receipt-ink" />
      <Row
        label={`Items (${bill.lines.reduce((s, l) => s + l.qty, 0)})`}
        value={money(totals.itemTotalPaise)}
      />
      {totals.discountPaise > 0 ? (
        <Row
          label={bill.billDiscount ? `Discount (${bill.billDiscount.reason})` : 'Discount'}
          value={`−${money(totals.discountPaise)}`}
        />
      ) : null}
      {taxed ? (
        <>
          <Row label="Taxable value" value={money(totals.taxablePaise)} />
          {totals.taxGroups.map((g) => (
            <div key={g.rateBp}>
              <Row label={`CGST ${g.rateBp / 200}%`} value={money(g.cgstPaise)} />
              <Row label={`SGST ${g.rateBp / 200}%`} value={money(g.sgstPaise)} />
            </div>
          ))}
        </>
      ) : null}
      {totals.roundOffPaise !== 0 ? (
        <Row
          label="Round off"
          value={`${totals.roundOffPaise > 0 ? '+' : '−'}${money(Math.abs(totals.roundOffPaise))}`}
        />
      ) : null}
      <div className="my-1 border-t border-receipt-ink" />
      <Row label="Total" value={formatINR(totals.totalPaise)} strong />
      {bill.payments.length > 0 ? (
        <p className="mt-1">
          {platform
            ? `Paid to ${platform}`
            : bill.payments.every((p) => p.mode === 'due')
              ? 'Not paid yet: on due'
              : split
                ? `Paid ${bill.payments.map((p) => `${PAID_BY[p.mode] ?? p.mode} ${formatINR(p.amountPaise)}`).join(' + ')}`
                : `Paid by ${PAID_BY[bill.payments[0]?.mode ?? 'cash'] ?? ''}`}
          {cash?.tenderedPaise
            ? ` · given ${formatINR(cash.tenderedPaise)}, change ${formatINR(change)}`
            : ''}
        </p>
      ) : null}
      {composition ? (
        <p className="mt-1 text-[0.9em]">
          Composition taxable person, not eligible to collect tax on supplies.
        </p>
      ) : null}
      {platform ? (
        <p className="mt-1 text-[0.9em]">
          GST on this order is collected and paid by {platform}, under section 9(5) of the CGST Act.
        </p>
      ) : null}
      {voided ? <p className="mt-1">Void: {voided.reason}</p> : null}
      {unpaid ? (
        <p className="mt-1 text-[0.9em]">
          Not a tax invoice. Your bill, with its number, is given when you pay.
        </p>
      ) : null}

      <div className="my-2 border-t border-dashed border-receipt-ink" />
      <p className="text-center">Thank you! Visit again.</p>
      {rate ? (
        <div className="mt-[2mm] flex flex-col items-center">
          <QrCode text={rate} label="QR to rate your visit" className="size-[24mm]" />
          <p>How was it? Scan to tell us.</p>
        </div>
      ) : null}
    </article>
  );
}
