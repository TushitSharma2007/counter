// Running orders at the counter: bills sent to the kitchen (as KOTs) and not paid yet. This
// device keeps the ones it works on in the outbox (they sync like bills); the outlet's other
// counters see them through the live view and can pick them up.
import type { DeviceAuth, LiveOrder, StoredRunningOrder } from '@repo/db';
import {
  advanceHeld,
  businessDate,
  makeReceipt,
  mergeReceipts,
  buildKot,
  cancelKot,
  cartReducer,
  cartTotals,
  joinCarts,
  mergeKots,
  resumeCart,
  takeOffKots,
  uuidv7,
  type Approver,
  type Cart,
  type Kot,
  type Receipt,
  type RunningOrderHeader,
  type TakenBy,
  type TaxSettings,
} from '@repo/pos-core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo } from 'react';
import { useOutletLive } from '../kitchen/live.ts';
import { outbox } from './sync.ts';

export interface KotContext {
  device: { id: string; code: string };
  outletId: string;
  by: { membershipId: string | null; name: string };
  dayCloseHour: number;
  /** The counter's open day (its drawer): KOTs stay on it until the day is closed. */
  businessDay?: string | undefined;
}

/** Spread into a ticket, bill or receipt: the open day, when there is one. */
export const openDay = (ctx: { businessDay?: string | undefined }) =>
  ctx.businessDay ? { businessDay: ctx.businessDay } : {};

type OrderBody = Omit<
  StoredRunningOrder,
  'localRev' | 'syncedRev' | 'status' | 'isOpen' | 'deviceId'
>;

function headerFor(
  ctx: KotContext,
  cart: Cart,
  existing: RunningOrderHeader | undefined,
  now: string,
): RunningOrderHeader {
  const table = cart.orderType === 'dine_in' && cart.table.trim() ? cart.table.trim() : null;
  const customerPhone = cart.customerPhone.length === 10 ? cart.customerPhone : null;
  const customerName = customerPhone && cart.customerName?.trim() ? cart.customerName.trim() : null;
  const channel = cart.channel ?? null;
  const channelOrderId = channel ? (cart.channelOrderId ?? null) : null;
  if (existing) {
    return {
      ...existing,
      orderType: cart.orderType,
      table,
      customerPhone,
      customerName,
      channel,
      channelOrderId,
      rev: existing.rev + 1,
    };
  }
  return {
    id: cart.orderId ?? uuidv7(),
    outletId: ctx.outletId,
    deviceId: ctx.device.id,
    orderType: cart.orderType,
    table,
    customerPhone,
    customerName,
    channel,
    channelOrderId,
    openedAt: now,
    openedBy: ctx.by,
    status: 'open',
    rev: 1,
  };
}

/** Sends what's new on the bill to the kitchen. Returns the ticket and the bill as it now stands. */
export async function sendKot(
  ctx: KotContext,
  cart: Cart,
  known: Kot[] = [],
): Promise<{ kot: Kot; cart: Cart }> {
  const now = new Date().toISOString();
  const stored = cart.orderId ? await outbox.runningOrder(cart.orderId) : undefined;
  const header = headerFor(ctx, cart, stored?.header, now);
  const withId: Cart = { ...cart, orderId: header.id };
  const { kot } = await outbox.sendKot(
    ctx.device.id,
    ctx.businessDay ?? businessDate(now, ctx.dayCloseHour),
    (seq) => {
      const ticket = buildKot({
        cart: withId,
        orderId: header.id,
        device: ctx.device,
        outletId: ctx.outletId,
        by: ctx.by,
        seq,
        now,
        dayCloseHour: ctx.dayCloseHour,
        ...openDay(ctx),
        newId: () => uuidv7(),
      });
      const after = cartReducer(withId, {
        type: 'sent',
        orderId: header.id,
        items: ticket.items.map((i) => ({ key: i.key, qty: i.qty })),
      });
      const order: OrderBody = {
        id: header.id,
        header,
        kots: [...mergeKots(stored?.kots ?? [], known), ticket],
        cart: after,
        updatedAt: now,
      };
      return { order, kot: ticket };
    },
  );
  const after = cartReducer(withId, {
    type: 'sent',
    orderId: header.id,
    items: kot.items.map((i) => ({ key: i.key, qty: i.qty })),
  });
  return { kot, cart: after };
}

/** Keeps a running order's bill (unsent items, discounts) on this device, e.g. when parking it. */
export async function saveRunning(
  ctx: KotContext,
  cart: Cart,
  kots: Kot[],
  /** As another counter last saved it, when it was opened or changed there. */
  known?: RunningOrderHeader,
): Promise<void> {
  if (!cart.orderId) return;
  const stored = await outbox.runningOrder(cart.orderId);
  const now = new Date().toISOString();
  const header = headerFor(ctx, cart, newest(stored?.header, known), now);
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header,
    kots: mergeKots(stored?.kots ?? [], kots),
    cart,
    updatedAt: now,
  });
}

/** The header changed last: the server ignores anything saved on top of an older one. */
function newest(
  mine: RunningOrderHeader | undefined,
  known: RunningOrderHeader | undefined,
): RunningOrderHeader | undefined {
  if (!mine || !known) return mine ?? known;
  return known.rev > mine.rev ? known : mine;
}

/** Puts a dine-in bill with nothing sent yet on its table, so every counter sees it there. */
export async function saveOnTable(ctx: KotContext, cart: Cart): Promise<void> {
  await saveRunning(ctx, { ...cart, orderId: cart.orderId ?? uuidv7() }, []);
}

/** One order as it is now: its bill, tickets and header. */
export interface TableOrder {
  cart: Cart;
  kots: Kot[];
  header: RunningOrderHeader;
}

/**
 * Two tables on one bill: `from`'s items and kitchen tickets go to `into`, and `from` is closed.
 * Returns the joined bill and its tickets.
 */
export async function joinOrders(
  ctx: KotContext,
  from: TableOrder,
  into: TableOrder,
): Promise<{ cart: Cart; kots: Kot[] }> {
  const cart = joinCarts(into.cart, from.cart);
  const moved = from.kots
    .filter((k) => !k.cancelled)
    .map((k) => ({ ...k, orderId: into.header.id, version: k.version + 1 }));
  const kots = mergeKots(into.kots, moved);
  // Into the new order first: if anything stops here, the items show twice rather than nowhere.
  await saveRunning(ctx, cart, kots, into.header);
  const now = new Date().toISOString();
  const stored = await outbox.runningOrder(from.header.id);
  const header = headerFor(ctx, from.cart, newest(stored?.header, from.header), now);
  const onto = into.header.table ? `Table ${into.header.table}` : 'another order';
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header: { ...header, status: 'cancelled', cancelReason: `Joined with ${onto}` },
    kots: [],
    cart: from.cart,
    updatedAt: now,
  });
  return { cart, kots };
}

export interface AdvanceOrder {
  customerPhone: string;
  customerName: string;
  /** When the customer collects it (ISO). */
  scheduledFor: string;
  note: string;
  /** Nothing taken yet is allowed: 0. */
  advancePaise: number;
  mode: TakenBy;
  shiftId?: string;
}

/**
 * Saves the bill on screen as an advance order (nothing goes to the kitchen yet) and records the
 * advance taken. It waits under Running until the day; any counter at the outlet can pick it up.
 */
export async function saveAdvanceOrder(
  ctx: KotContext,
  cart: Cart,
  kots: Kot[],
  advance: AdvanceOrder,
): Promise<{ orderId: string; receipt?: Receipt }> {
  const now = new Date().toISOString();
  const withCustomer: Cart = {
    ...cart,
    customerPhone: advance.customerPhone,
    customerName: advance.customerName.trim(),
  };
  const stored = cart.orderId ? await outbox.runningOrder(cart.orderId) : undefined;
  const base = headerFor(ctx, withCustomer, stored?.header, now);
  const note = advance.note.trim();
  const header: RunningOrderHeader = {
    ...base,
    scheduledFor: advance.scheduledFor,
    note: note === '' ? null : note.slice(0, 200),
  };
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header,
    kots: mergeKots(stored?.kots ?? [], kots),
    cart: { ...withCustomer, orderId: header.id },
    updatedAt: now,
  });
  if (advance.advancePaise <= 0) return { orderId: header.id };
  const receipt = makeReceipt({
    kind: 'advance',
    deviceId: ctx.device.id,
    shiftId: advance.shiftId ?? null,
    customerPhone: advance.customerPhone,
    orderId: header.id,
    mode: advance.mode,
    amountPaise: advance.advancePaise,
    by: ctx.by,
    now,
    dayCloseHour: ctx.dayCloseHour,
    ...openDay(ctx),
  });
  await outbox.addReceipt(receipt);
  return { orderId: header.id, receipt };
}

/** Takes sent items off their tickets, with a reason. Returns the bill and the changed tickets. */
export async function takeOff(
  ctx: KotContext,
  cart: Cart,
  kots: Kot[],
  off: { key: string; qty: number; reason: string; approvedBy?: Approver },
): Promise<{ cart: Cart; changed: Kot[] }> {
  const now = new Date().toISOString();
  const changed = takeOffKots(kots, { ...off, by: ctx.by, at: now });
  const after = cartReducer(cart, { type: 'unsend', key: off.key, qty: off.qty });
  const stored = cart.orderId ? await outbox.runningOrder(cart.orderId) : undefined;
  const header = headerFor(ctx, after, stored?.header, now);
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header,
    kots: mergeKots(kots, changed),
    cart: after,
    updatedAt: now,
  });
  return { cart: after, changed };
}

/** Cancels a running order and every ticket on it. */
export async function cancelRunning(
  ctx: KotContext,
  cart: Cart,
  kots: Kot[],
  reason: string,
  approvedBy?: Approver,
): Promise<Kot[]> {
  if (!cart.orderId) return [];
  const now = new Date().toISOString();
  const stored = await outbox.runningOrder(cart.orderId);
  const header = headerFor(ctx, cart, stored?.header, now);
  const cancelled = kots.map((k) =>
    cancelKot(k, { at: now, by: ctx.by, reason, ...(approvedBy ? { approvedBy } : {}) }),
  );
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header: { ...header, status: 'cancelled', cancelReason: reason.trim() },
    kots: cancelled,
    cart,
    updatedAt: now,
  });
  return cancelled.filter((k, i) => k !== kots[i]);
}

/** Paid: the order is closed here (the server closes it when the bill arrives). */
export async function markBilled(ctx: KotContext, cart: Cart, kots: Kot[]): Promise<void> {
  if (!cart.orderId) return;
  const stored = await outbox.runningOrder(cart.orderId);
  const now = new Date().toISOString();
  const header = headerFor(ctx, cart, stored?.header, now);
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header: { ...header, status: 'billed' },
    kots: mergeKots(stored?.kots ?? [], kots),
    cart,
    updatedAt: now,
  });
}

export interface RunningEntry {
  id: string;
  header: RunningOrderHeader;
  kots: Kot[];
  /** The bill as it would come back on screen. */
  cart: Cart;
  totalPaise: number;
  /** Opened, or last changed, on another counter: pick it up from the server's copy. */
  elsewhere: boolean;
  /** Advance still held for this order (taken here or anywhere at the outlet). */
  advancePaise: number;
}

/**
 * The outlet's running orders, from this device and from the server (other counters), merged.
 * `live` is the server's view, or undefined while offline.
 */
export function useRunning(
  ctx: KotContext,
  device: DeviceAuth,
  tax: TaxSettings,
  enabled: boolean,
) {
  const queryClient = useQueryClient();
  const localKey = ['running-local', ctx.device.id];
  const local = useQuery({
    queryKey: localKey,
    enabled,
    queryFn: async () => ({
      open: await outbox.openRunningOrders(ctx.device.id),
      closed: await outbox.closedRunningIds(
        ctx.device.id,
        new Date(Date.now() - 2 * 86_400_000).toISOString(),
      ),
    }),
  });
  const live = useOutletLive(ctx.outletId, device, enabled);
  const advances = useQuery({
    queryKey: ['running-advances', ctx.device.id],
    enabled,
    queryFn: () => outbox.advances(ctx.device.id),
  });

  const entries = useMemo(
    () =>
      mergeRunning(
        local.data?.open ?? [],
        live.data?.filter((o) => !local.data?.closed.includes(o.id)),
        advances.data ?? [],
        tax,
      ),
    [local.data, live.data, advances.data, tax],
  );
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['running-local', ctx.device.id] });
    void queryClient.invalidateQueries({ queryKey: ['running-advances', ctx.device.id] });
    void queryClient.invalidateQueries({ queryKey: ['outlet-live', ctx.outletId] });
  }, [queryClient, ctx.device.id, ctx.outletId]);

  return { entries, live: live.data, refresh };
}

/** This device's copy of a ticket is ahead of the server's (not synced yet). */
function isNewer(mine: Kot, server: Kot | undefined): boolean {
  return !server || mine.version > server.version;
}

/** Just the header of the server's copy, without its tickets and draft. */
function headerOf(order: LiveOrder): RunningOrderHeader {
  return {
    id: order.id,
    outletId: order.outletId,
    deviceId: order.deviceId,
    orderType: order.orderType,
    table: order.table,
    customerPhone: order.customerPhone,
    customerName: order.customerName ?? null,
    scheduledFor: order.scheduledFor ?? null,
    note: order.note ?? null,
    channel: order.channel ?? null,
    channelOrderId: order.channelOrderId ?? null,
    openedAt: order.openedAt,
    openedBy: order.openedBy,
    status: order.status,
    rev: order.rev,
  };
}

function mergeRunning(
  local: StoredRunningOrder[],
  live: LiveOrder[] | undefined,
  localAdvances: Receipt[],
  tax: TaxSettings,
): RunningEntry[] {
  const out = new Map<string, RunningEntry>();
  const serverById = new Map((live ?? []).map((o) => [o.id, o]));
  const advanceFor = (id: string) =>
    advanceHeld(
      mergeReceipts<Pick<Receipt, 'id' | 'kind' | 'amountPaise'>>(
        localAdvances.filter((r) => r.orderId === id),
        serverById.get(id)?.advances ?? [],
      ),
    );
  const serverKots = new Map((live ?? []).flatMap((o) => o.kots.map((k) => [k.id, k])));
  for (const order of local) {
    const server = serverById.get(order.id);
    // Paid or cancelled on another counter: gone from here too.
    if (server && server.status !== 'open') continue;
    // A ticket another counter moved to a joined table's order is no longer this one's.
    const gone = new Set(
      (live ?? []).filter((o) => o.id !== order.id).flatMap((o) => o.kots.map((k) => k.id)),
    );
    const kots = mergeKots(order.kots, server?.kots ?? []).filter(
      (k) => !gone.has(k.id) || isNewer(k, serverKots.get(k.id)),
    );
    const newer = server && server.rev > order.header.rev ? server : undefined;
    const header = newer ? headerOf(newer) : order.header;
    const cart = resumeCart(header, kots, newer?.draft ?? order.cart);
    out.set(order.id, {
      id: order.id,
      header,
      kots,
      cart,
      totalPaise: cartTotals(cart, tax).totalPaise,
      elsewhere: newer !== undefined,
      advancePaise: advanceFor(order.id),
    });
  }
  for (const server of live ?? []) {
    if (server.status !== 'open' || out.has(server.id)) continue;
    const cart = resumeCart(server, server.kots, server.draft ?? undefined);
    out.set(server.id, {
      id: server.id,
      header: headerOf(server),
      kots: server.kots,
      cart,
      totalPaise: cartTotals(cart, tax).totalPaise,
      elsewhere: true,
      advancePaise: advanceFor(server.id),
    });
  }
  return [...out.values()].sort((a, b) => a.header.openedAt.localeCompare(b.header.openedAt));
}
