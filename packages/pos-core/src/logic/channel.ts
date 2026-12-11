// Orders that came through Zomato or Swiggy: their prices, and who pays the GST on them.
import type { TaxSettings } from './bill.ts';
import type { Cart } from './cart.ts';

export type Channel = 'zomato' | 'swiggy';

export const CHANNELS: readonly Channel[] = ['zomato', 'swiggy'];
export const CHANNEL_LABEL: Record<Channel, string> = { zomato: 'Zomato', swiggy: 'Swiggy' };

/** What one platform charges for the café's menu. */
export interface PlatformPrices {
  platform: Channel;
  /** Against the menu: 2000 = 20% above it. */
  markupBp: number;
  /** Prices that don't follow the markup, by priceKey, in paise. */
  prices: Record<string, number>;
}

/** How a platform's own price for an item (or one size of it) is kept. */
export function priceKey(itemId: string, variantId?: string): string {
  return variantId ? `${itemId}|${variantId}` : itemId;
}

/** A menu price with the platform's markup, to a whole rupee as platforms list them. */
export function markedUp(paise: number, markupBp: number): number {
  return Math.max(0, Math.round((paise * (10_000 + markupBp)) / 1_000_000) * 100);
}

/** What an item (or one size of it) sells for on the platform: its own price there, or the markup. */
export function platformPrice(
  platform: PlatformPrices,
  menuPaise: number,
  itemId: string,
  variantId?: string,
): number {
  return platform.prices[priceKey(itemId, variantId)] ?? markedUp(menuPaise, platform.markupBp);
}

/**
 * The tax rules for a bill. On restaurant orders the platform collects and pays the GST (section
 * 9(5) of the CGST Act), so the café charges none on them.
 */
export function billTax(cart: Pick<Cart, 'channel'>, tax: TaxSettings): TaxSettings {
  return cart.channel ? { ...tax, gstScheme: 'platform' } : tax;
}

/** "Zomato 4821", or just "Zomato" before the ID is typed. */
export function channelLabel(order: {
  channel?: Channel | null;
  channelOrderId?: string | null;
}): string | null {
  if (!order.channel) return null;
  const id = order.channelOrderId?.trim();
  return id ? `${CHANNEL_LABEL[order.channel]} ${id}` : CHANNEL_LABEL[order.channel];
}
