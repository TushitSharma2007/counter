import type { RunningOrderHeader } from '@repo/pos-core';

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

/** Where a running order is: its table, or the kind of order. */
export function runningLabel(header: Pick<RunningOrderHeader, 'table' | 'orderType'>): string {
  return header.table ? `Table ${header.table}` : ORDER_TYPE_LABEL[header.orderType];
}
