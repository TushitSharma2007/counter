// The outlet's menu for billing: loaded from the database, kept on the device so billing still
// works offline (CLAUDE.md §7: menu and prices are server-authoritative and cached).
import { fetchMenu, type Menu, type MenuItem } from '@repo/db';
import { markedUp, platformPrice, type CartLine, type PlatformPrices } from '@repo/pos-core';
import { useQuery } from '@tanstack/react-query';
import { db } from '../lib/db.ts';

const cacheKey = (outletId: string) => `counter.menu.${outletId}`;

function readCached(outletId: string): Menu | undefined {
  try {
    const raw = localStorage.getItem(cacheKey(outletId));
    return raw ? (JSON.parse(raw) as Menu) : undefined;
  } catch {
    return undefined;
  }
}

export function useMenu(outletId: string) {
  return useQuery({
    queryKey: ['menu', outletId],
    queryFn: async () => {
      const menu = await fetchMenu(db, { outletId });
      localStorage.setItem(cacheKey(outletId), JSON.stringify(menu));
      return menu;
    },
    initialData: () => readCached(outletId),
    initialDataUpdatedAt: 0, // refresh the cached copy whenever we can
    staleTime: 60_000,
  });
}

/** The menu at a platform's prices, or the outlet's own without one. */
export function menuOn(menu: Menu, platform: PlatformPrices | undefined): Menu {
  if (!platform) return menu;
  return {
    ...menu,
    items: menu.items.map((i) => ({
      ...i,
      pricePaise: platformPrice(platform, i.pricePaise, i.id),
      variants: i.variants.map((v) => ({
        ...v,
        pricePaise: platformPrice(platform, v.pricePaise, i.id, v.id),
      })),
    })),
    modifierGroups: Object.fromEntries(
      Object.entries(menu.modifierGroups).map(([id, g]) => [
        id,
        {
          ...g,
          options: g.options.map((m) => ({
            ...m,
            pricePaise: markedUp(m.pricePaise, platform.markupBp),
          })),
        },
      ]),
    ),
  };
}

/** Lines already on the bill, at this menu's prices. One no longer on the menu keeps its price. */
export function repriced(lines: CartLine[], menu: Menu): CartLine[] {
  const addOns = new Map(
    Object.values(menu.modifierGroups).flatMap((g) => g.options.map((m) => [m.id, m.pricePaise])),
  );
  return lines.map((line) => {
    // A loyalty reward stays free whatever the price list.
    if (line.reward) return line;
    const item = menu.items.find((i) => i.id === line.itemId);
    const size = line.variant;
    const base = size
      ? item?.variants.find((v) => v.id === size.id || v.name === size.name)?.pricePaise
      : item?.pricePaise;
    if (base === undefined) return line;
    const modifiers = line.modifiers.map((m) => ({
      ...m,
      pricePaise: addOns.get(m.id) ?? m.pricePaise,
    }));
    return {
      ...line,
      modifiers,
      unitPaise: base + modifiers.reduce((sum, m) => sum + m.pricePaise, 0),
    };
  });
}

/** A tap must ask which size; otherwise it adds straight to the bill. */
export function needsSize(item: MenuItem): boolean {
  return item.variants.length > 0;
}

/** Has sizes or add-ons to choose from (long-press to open them). */
export function hasOptions(item: MenuItem): boolean {
  return needsSize(item) || item.modifierGroupIds.length > 0;
}

/** The lowest price on the menu, for "from ₹149" on items with sizes. */
export function fromPrice(item: MenuItem): number {
  return item.variants.length > 0
    ? Math.min(...item.variants.map((v) => v.pricePaise))
    : item.pricePaise;
}

/** Search by name or short code; an exact code match comes first. Sold-out items come last. */
export function searchItems(items: MenuItem[], query: string): MenuItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const exact = items.filter((item) => item.code.toLowerCase() === q);
  const rest = items.filter(
    (item) =>
      !exact.includes(item) &&
      (item.name.toLowerCase().includes(q) || item.code.toLowerCase().startsWith(q)),
  );
  return [...exact, ...rest].sort((a, b) => Number(b.available) - Number(a.available));
}
