import type { BillingContext } from '@repo/db';
import type { OrderPayload } from '@repo/pos-core';
import { formatINR } from '@repo/ui';

/** What a bill, its links and its receipt need to know about the shop. */
export interface ShopContext {
  org: Pick<BillingContext['org'], 'name' | 'gstin'>;
  outlet: Pick<BillingContext['outlet'], 'name' | 'address' | 'city' | 'feedbackEnabled'>;
}

/** Where this customer rates the visit, or undefined when the outlet doesn't ask. */
export function feedbackUrl(bill: OrderPayload, context: ShopContext): string | undefined {
  // A platform asks its own customers, and theirs never see this bill.
  return context.outlet.feedbackEnabled && !bill.channel
    ? `${location.origin}/feedback?b=${bill.id}`
    : undefined;
}

/** The customer's bill on their phone (the eBill page), where they can also rate the visit. */
export function ebillUrl(bill: OrderPayload): string {
  return `${location.origin}/ebill?b=${bill.id}`;
}

/** The eBill message for WhatsApp (wa.me, free): who, which bill, how much, and the link. */
export function whatsAppText(bill: OrderPayload, context: ShopContext): string {
  return [
    `${context.org.name}, ${context.outlet.name}`,
    `Bill ${bill.billNumber} · ${formatINR(bill.totals.totalPaise)}`,
    '',
    `Your bill: ${ebillUrl(bill)}`,
    '',
    feedbackUrl(bill, context)
      ? 'Thank you! Tell us how it was on the same page.'
      : 'Thank you! Visit again.',
  ].join('\n');
}

export function whatsAppLink(bill: OrderPayload, context: ShopContext): string {
  const text = encodeURIComponent(whatsAppText(bill, context));
  return bill.customerPhone
    ? `https://wa.me/91${bill.customerPhone}?text=${text}`
    : `https://wa.me/?text=${text}`;
}
