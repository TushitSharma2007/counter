import type { OrderType, PaymentMode } from '@repo/pos-core';

export const ORDER_TYPES: { value: OrderType; label: string }[] = [
  { value: 'counter', label: 'Counter' },
  { value: 'takeaway', label: 'Takeaway' },
  { value: 'dine_in', label: 'Dine-in' },
  { value: 'delivery', label: 'Delivery' },
];

export const PAYMENT_MODES: { value: Exclude<PaymentMode, 'split'>; label: string }[] = [
  { value: 'cash', label: 'Cash' },
  { value: 'upi', label: 'UPI' },
  { value: 'card', label: 'Card' },
];

/** One tap at a busy counter; anything else is typed. */
export const LINE_NOTES = ['Less sugar', 'No sugar', 'Extra hot', 'Less ice', 'No ice', 'Parcel'];

export const DISCOUNT_REASONS = [
  'Regular customer',
  'Staff',
  'Complaint',
  'Offer',
  'Owner’s guest',
];

/** Percent steps offered for a quick discount, in basis points. */
export const DISCOUNT_STEPS_BP = [500, 1_000, 1_500, 2_000];
