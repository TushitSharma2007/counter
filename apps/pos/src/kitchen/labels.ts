import type { RunningOrderHeader } from '@repo/pos-core';

export const ORDER_TYPE_LABEL: Record<RunningOrderHeader['orderType'], string> = {
  counter: 'Counter',
  takeaway: 'Takeaway',
  dine_in: 'Dine-in',
  delivery: 'Delivery',
};

/** Where a running order is: its table, or the kind of order. */
export function runningLabel(header: Pick<RunningOrderHeader, 'table' | 'orderType'>): string {
  return header.table ? `Table ${header.table}` : ORDER_TYPE_LABEL[header.orderType];
}
