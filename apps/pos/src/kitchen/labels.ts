import { CHANNEL_LABEL, channelLabel, type RunningOrderHeader } from '@repo/pos-core';

export const ORDER_TYPE_LABEL: Record<RunningOrderHeader['orderType'], string> = {
  counter: 'Counter',
  takeaway: 'Takeaway',
  dine_in: 'Dine-in',
  delivery: 'Delivery',
};

/** How long it has waited: "12 min", then "3 h" once minutes stop meaning much. */
export function waited(minutes: number): string {
  if (minutes < 120) return `${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${String(hours)} h` : `${String(Math.floor(hours / 24))} days`;
}

type Where = Pick<RunningOrderHeader, 'table' | 'orderType' | 'channel' | 'channelOrderId'>;

/** Where a running order is: its table, its platform and ID, or the kind of order. */
export function runningLabel(header: Where): string {
  return (
    channelLabel(header) ??
    (header.table ? `Table ${header.table}` : ORDER_TYPE_LABEL[header.orderType])
  );
}

/** The kind of order in reports: Zomato and Swiggy apart from the café's own deliveries. */
export function typeLabel(t: {
  type: RunningOrderHeader['orderType'];
  channel: RunningOrderHeader['channel'];
}): string {
  return t.channel ? CHANNEL_LABEL[t.channel] : ORDER_TYPE_LABEL[t.type];
}
