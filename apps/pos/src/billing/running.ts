// Running orders at the counter: bills sent to the kitchen (as KOTs) and not paid yet. This
// device keeps the ones it works on in the outbox (they sync like bills); the outlet's other
// counters see them through the live view and can pick them up.
import type { DeviceAuth, LiveOrder, StoredRunningOrder } from '@repo/db';
import {
  businessDate,
  buildKot,
  cancelKot,
  cartReducer,
  cartTotals,
  mergeKots,
  resumeCart,
  takeOffKots,
  uuidv7,
  type Approver,
  type Cart,
  type Kot,
  type RunningOrderHeader,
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
}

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
  if (existing) {
    return { ...existing, orderType: cart.orderType, table, customerPhone, rev: existing.rev + 1 };
  }
  return {
    id: cart.orderId ?? uuidv7(),
    outletId: ctx.outletId,
    deviceId: ctx.device.id,
    orderType: cart.orderType,
    table,
    customerPhone,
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
    businessDate(now, ctx.dayCloseHour),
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
export async function saveRunning(ctx: KotContext, cart: Cart, kots: Kot[]): Promise<void> {
  if (!cart.orderId) return;
  const stored = await outbox.runningOrder(cart.orderId);
  const now = new Date().toISOString();
  const header = headerFor(ctx, cart, stored?.header, now);
  await outbox.saveRunningOrder(ctx.device.id, {
    id: header.id,
    header,
    kots: mergeKots(stored?.kots ?? [], kots),
    cart,
    updatedAt: now,
  });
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
  /** Opened on another counter and not picked up here. */
  elsewhere: boolean;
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
    queryFn: () => outbox.openRunningOrders(ctx.device.id),
  });
  const live = useOutletLive(ctx.outletId, device, enabled);

  const entries = useMemo(
    () => mergeRunning(local.data ?? [], live.data, tax),
    [local.data, live.data, tax],
  );
  const refresh = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['running-local', ctx.device.id] });
    void queryClient.invalidateQueries({ queryKey: ['outlet-live', ctx.outletId] });
  }, [queryClient, ctx.device.id, ctx.outletId]);

  return { entries, live: live.data, refresh };
}

function mergeRunning(
  local: StoredRunningOrder[],
  live: LiveOrder[] | undefined,
  tax: TaxSettings,
): RunningEntry[] {
  const out = new Map<string, RunningEntry>();
  const serverById = new Map((live ?? []).map((o) => [o.id, o]));
  for (const order of local) {
    const server = serverById.get(order.id);
    // Paid or cancelled on another counter: gone from here too.
    if (server && server.status !== 'open') continue;
    const kots = mergeKots(order.kots, server?.kots ?? []);
    const cart = resumeCart(order.header, kots, order.cart);
    out.set(order.id, {
      id: order.id,
      header: order.header,
      kots,
      cart,
      totalPaise: cartTotals(cart, tax).totalPaise,
      elsewhere: false,
    });
  }
  for (const server of live ?? []) {
    if (server.status !== 'open' || out.has(server.id)) continue;
    const cart = resumeCart(server, server.kots);
    out.set(server.id, {
      id: server.id,
      header: server,
      kots: server.kots,
      cart,
      totalPaise: cartTotals(cart, tax).totalPaise,
      elsewhere: true,
    });
  }
  return [...out.values()].sort((a, b) => a.header.openedAt.localeCompare(b.header.openedAt));
}
