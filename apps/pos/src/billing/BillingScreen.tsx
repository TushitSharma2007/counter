import {
  Button,
  Dialog,
  cx,
  DialogContent,
  formatINR,
  Icon,
  Sheet,
  SheetContent,
  toast,
} from '@repo/ui';
import { Lock } from 'lucide-react';
import { ago } from '../lib/time.ts';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TopBar, type TopBarProps } from '../components/TopBar.tsx';
import type { Menu, MenuItem } from '@repo/db';
import {
  billingDay,
  businessDate,
  buildOrder,
  daysBetween,
  draftBill,
  EMPTY_CART,
  cartFromBill,
  cartTotals,
  discountAmount,
  discountNeedsApproval,
  financialYear,
  DEFAULT_TAX,
  kotNeedsApproval,
  makeReceipt,
  unsentItems,
  type Cart,
  type CartAction,
  type Channel,
  type Kot,
  type OrderPayload,
  type PaymentPart,
  type ShiftSummary,
} from '@repo/pos-core';
import {
  fetchCustomerDue,
  lookupCustomer,
  unredeemReward,
  type Redeemed,
  type StoredBill,
  type StoredShift,
} from '@repo/db';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { db } from '../lib/db.ts';
import { ApproveDiscountDialog } from './ApproveDiscountDialog.tsx';
import { BillsSheet } from './BillsSheet.tsx';
import { DiscountDialog } from './DiscountDialog.tsx';
import { LineDialog } from './LineDialog.tsx';
import { DaySlip } from './DaySlip.tsx';
import { useDrawer } from './drawer.ts';
import { DrawerSheet } from './DrawerSheet.tsx';
import { savedPaperWidth, usePrint } from './print.ts';
import { DayClosed, StartDay } from './StartDay.tsx';
import { PaidSheet } from './PaidSheet.tsx';
import { outbox, useSync } from './sync.ts';
import type { Approver } from './VoidDialog.tsx';
import { BillPanel } from './BillPanel.tsx';
import { HeldSheet } from './HeldSheet.tsx';
import { menuOn, needsSize, repriced, searchItems, useMenu } from './menu-data.ts';
import { OnlineOrderDialog } from './OnlineOrderDialog.tsx';
import { ALL, CategoryChips, CategoryRail, ItemGrid } from './Menu.tsx';
import { OptionsDialog, type OptionsChoice } from './OptionsDialog.tsx';
import { PayDialog, type PaidExtras } from './PayDialog.tsx';
import { AdvanceDialog } from './AdvanceDialog.tsx';
import { CounterSheet } from './CounterSheet.tsx';
import { CupsSheet } from './CupsSheet.tsx';
import { useOutletCups } from './cups.ts';
import { StockInSheet } from './StockInSheet.tsx';
import { useCounterStock } from './stock-in.ts';
import { feedbackUrl } from './share.ts';
import { showCustomer, type CustomerView } from '../customer/screen.ts';
import { collectAt } from './collect-at.ts';
import { DuesSheet } from './DuesSheet.tsx';
import { useStampQueue } from '../loyalty/queue.ts';
import { StampsSheet } from '../loyalty/StampsSheet.tsx';
import { useBilling } from './state.ts';
import { KotSlip } from '../kitchen/KotSlip.tsx';
import { KitchenChangeDialog, type KitchenChange } from './KitchenChangeDialog.tsx';
import { printsKots, setPrintsKots } from './print-kots.ts';
import {
  cancelRunning,
  joinOrders,
  markBilled,
  saveAdvanceOrder,
  saveOnTable,
  saveRunning,
  sendKot,
  openDay,
  takeOff,
  useRunning,
  type KotContext,
  type RunningEntry,
} from './running.ts';
import { SplitBillDialog, type SplitPart } from './SplitBillDialog.tsx';
import { SplitPaidSheet } from './SplitPaidSheet.tsx';
import {
  markPrinted,
  printedRemoteKots,
  printsRemoteKots,
  remoteSlips,
  setPrintsRemoteKots,
} from './remote-kots.ts';
import { RunningSheet } from './RunningSheet.tsx';
import { TableMapDialog } from './TableMap.tsx';
import { Receipt } from './Receipt.tsx';
import { runningLabel } from '../kitchen/labels.ts';
import { markBusy } from '../lib/updates.ts';

export interface BillingScreenProps {
  outletId: string;
  outletName: string;
  /** This device's counter: a shared tablet (with its key) or the owner's own phone at this outlet. */
  device: { id: string; code: string; secret?: string };
  /** Recorded on every bill. */
  billedBy: OrderPayload['billedBy'];
  /** Managers who can approve a void here with their PIN (shared tablets). */
  approvers: Approver[];
  /** On an owner's or manager's own phone, they approve voids themselves. */
  selfApprover?: Approver;
  /** Who is billing: the PIN-signed-in staff member, or the owner on their own phone. */
  staff: { id: string; name: string; role: string };
  /** Lock (shared tablet) or Outlets (owner's phone). */
  endAction: TopBarProps['endAction'];
  /** A strip under the top bar, e.g. "signed in offline". */
  banner?: ReactNode;
  /** Counter tablets keep a cash drawer: start the day, cash in/out, close the day. */
  keepsDrawer?: boolean;
  /** A personal device: its cash drawer switch, in this counter's settings. */
  personalDrawer?: { on: boolean; onChange: (on: boolean) => void };
  /** Off for a captain: orders and KOTs only, starting from the tables. */
  takesPayments?: boolean;
  /** Opens the outlet's live kitchen view. */
  onOpenLive?: () => void;
}

/**
 * The billing screen (CLAUDE.md §5 item 3): one-handed on a tablet, keyboard-fast on a PC.
 * Used by shared counter tablets and by owners and managers on their own phones.
 */
const dayName = new Intl.DateTimeFormat('en-IN', {
  weekday: 'long',
  day: 'numeric',
  month: 'short',
  timeZone: 'Asia/Kolkata',
});

export function BillingScreen(props: BillingScreenProps) {
  const menu = useMenu(props.outletId);
  if (!menu.data) {
    return (
      <div className="grid min-h-dvh place-items-center px-6 text-center text-ink-2">
        {menu.isError
          ? 'Couldn’t load the menu. Connect to the internet once so this device can keep a copy.'
          : 'Loading the menu…'}
      </div>
    );
  }
  return <Billing {...props} menu={menu.data} />;
}

function Billing({
  outletName,
  device,
  billedBy,
  approvers,
  selfApprover,
  staff,
  endAction,
  banner,
  keepsDrawer = false,
  personalDrawer,
  takesPayments = true,
  onOpenLive,
  outletId,
  menu,
}: BillingScreenProps & { menu: Menu }) {
  const context = menu.billing;
  const gstScheme = context?.org.gstScheme;
  const pricesIncludeTax = context?.org.pricesIncludeTax;
  const tax = useMemo(
    () =>
      gstScheme === undefined || pricesIncludeTax === undefined
        ? DEFAULT_TAX
        : { ...DEFAULT_TAX, gstScheme, pricesIncludeTax },
    [gstScheme, pricesIncludeTax],
  );
  const kitchenOn = context?.outlet.kotsEnabled ?? false;
  const sync = useSync({
    deviceId: device.id,
    ...(context ? { dayCloseHour: context.org.dayCloseHour } : {}),
    ...(device.secret ? { secret: device.secret } : {}),
  });
  const { cart, dispatch, totals, count, held, hold, resume } = useBilling(tax);
  /** The menu as it sells on this bill: Zomato and Swiggy have their own prices. */
  const platforms = context?.platforms;
  const shown = useMemo(
    () =>
      menuOn(
        menu,
        platforms?.find((p) => p.platform === cart.channel),
      ),
    [menu, platforms, cart.channel],
  );
  const pickChannel = (channel: Channel | null) => {
    const prices = menuOn(
      menu,
      platforms?.find((p) => p.platform === channel),
    );
    dispatch({ type: 'channel', channel, lines: repriced(cart.lines, prices) });
  };
  const drawer = useDrawer({
    enabled: keepsDrawer,
    deviceId: device.id,
    ...(device.secret ? { secret: device.secret } : {}),
    by: billedBy,
    ...(context ? { dayCloseHour: context.org.dayCloseHour } : {}),
  });
  const drawerDay = drawer.status === 'open' ? drawer.shift.open.businessDate : undefined;
  const clockDay = businessDate(new Date().toISOString(), context?.org.dayCloseHour ?? 4);
  /**
   * The open drawer's day: bills, KOTs and receipts stay on it until Close the day, through the
   * next day at most. A drawer older than that was forgotten, and bills go on today.
   */
  const openBusinessDay = billingDay(
    drawerDay,
    new Date().toISOString(),
    context?.org.dayCloseHour ?? 4,
  );
  /** Past the clock's business day with the drawer still open: remind staff to close it. */
  const staleDay = drawerDay !== undefined && drawerDay < clockDay ? drawerDay : undefined;
  /** Forgotten: bills have moved on to today, but the drawer still waits to be counted. */
  const forgotten = staleDay !== undefined && daysBetween(staleDay, clockDay) > 1;
  /** Asked once each time billing opens with an old day still open. */
  const [askedStale, setAskedStale] = useState(false);
  const kotContext: KotContext = {
    device: { id: device.id, code: device.code },
    outletId: context?.outlet.id ?? '',
    by: billedBy,
    dayCloseHour: context?.org.dayCloseHour ?? 4,
    businessDay: openBusinessDay,
  };
  const running = useRunning(
    kotContext,
    { deviceId: device.id, ...(device.secret ? { secret: device.secret } : {}) },
    tax,
    // On even with KOTs off: advance orders wait here.
    context !== undefined,
  );
  /** The running order on screen: its tickets as last saved here, kept fresh from the server. */
  const [screenKots, setScreenKots] = useState<Kot[]>([]);
  const onScreen = cart.orderId ? running.entries.find((e) => e.id === cart.orderId) : undefined;
  const activeKots = onScreen?.kots ?? screenKots;
  /** Advance already taken for the order on screen. */
  const heldAdvance = onScreen?.advancePaise ?? 0;
  const [advanceOpen, setAdvanceOpen] = useState(false);
  const [duesOpen, setDuesOpen] = useState(false);
  /** Cash + UPI or On due picked on the bill's payment row (the cart keeps cash, UPI, card). */
  const [payExtra, setPayExtra] = useState<'cashupi' | 'due'>();
  /** Clear due on a bill opens Dues on its number and amount. */
  const [duesStart, setDuesStart] = useState<{ phone: string; amountPaise: number }>();
  const [stampsOpen, setStampsOpen] = useState(false);
  const stamps = useStampQueue(menu.orgId, outletId);
  const [runningOpen, setRunningOpen] = useState(false);
  const [change, setChange] = useState<KitchenChange>();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerView, setDrawerView] = useState<'summary' | 'close'>('summary');
  // A new version of Counter never loads over a bill being made or the drawer being counted.
  const making = cart.lines.length > 0 || drawerOpen;
  useEffect(() => {
    markBusy(making);
    return () => {
      markBusy(false);
    };
  }, [making]);
  const [closedDay, setClosedDay] = useState<{ shift: StoredShift; summary: ShiftSummary }>();
  const { print, portal, busy: printerBusy } = usePrint();
  const [paidBill, setPaidBill] = useState<StoredBill>();
  const [splitting, setSplitting] = useState(false);
  const [counterOpen, setCounterOpen] = useState(false);
  const [cupsOpen, setCupsOpen] = useState(false);
  const cupDevice = useMemo(
    () => ({ deviceId: device.id, ...(device.secret ? { secret: device.secret } : {}) }),
    [device.id, device.secret],
  );
  const cups = useOutletCups(outletId, cupDevice);
  const counterStock = useCounterStock(takesPayments ? outletId : '', cupDevice);
  const [stockInOpen, setStockInOpen] = useState(false);
  const [splitBills, setSplitBills] = useState<StoredBill[]>();
  const [billsOpen, setBillsOpen] = useState(false);

  const [category, setCategory] = useState(ALL);
  const [search, setSearch] = useState('');
  const [optionsFor, setOptionsFor] = useState<MenuItem>();
  const [paying, setPaying] = useState(false);
  const [savingOnline, setSavingOnline] = useState(false);
  const [heldOpen, setHeldOpen] = useState(false);
  const [lineKeyOpen, setLineKeyOpen] = useState<string>();
  const [discountOpen, setDiscountOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const queryClient = useQueryClient();
  const customer = useQuery({
    queryKey: ['customer-glance', menu.orgId, cart.customerPhone],
    enabled: cart.customerPhone.length === 10 && navigator.onLine,
    queryFn: () => lookupCustomer(db, menu.orgId, cart.customerPhone),
  });
  /** What the customer on the bill still owes, shown on the bill with Clear due. */
  const customerDue = useQuery({
    queryKey: ['customer-due', menu.orgId, cart.customerPhone],
    enabled: takesPayments && cart.customerPhone.length === 10 && navigator.onLine,
    queryFn: () => fetchCustomerDue(db, menu.orgId, cart.customerPhone),
  });
  // An offer on Zomato or Swiggy is agreed with them, not given away here.
  const needsApproval =
    !cart.channel && !cart.discountApprovedBy && discountNeedsApproval(totals, staff.role);

  /** This device has a KOT printer: KOT & Print shows, and changes to sent items print too. */
  const [kotPrinter, setKotPrinter] = useState(printsKots);
  const printKot = (
    kot: Kot,
    order: Cart,
    kotChange?: Kot['changes'][number],
    duplicate = false,
  ) => {
    const width = savedPaperWidth();
    print(
      <KotSlip
        kot={kot}
        order={{
          orderType: order.orderType,
          channel: order.channel ?? null,
          channelOrderId: order.channelOrderId ?? null,
          table: order.orderType === 'dine_in' && order.table.trim() ? order.table.trim() : null,
        }}
        outletName={outletName}
        {...(kotChange ? { change: kotChange } : {})}
        duplicate={duplicate}
        width={width}
      />,
      width,
    );
  };

  /** With "print KOTs from other devices" on: whatever they send comes out of this printer. */
  const [othersPrint, setOthersPrint] = useState(printsRemoteKots);
  useEffect(() => {
    if (!kotPrinter || !othersPrint || printerBusy || !running.live) return;
    const slips = remoteSlips(running.live, device.id, printedRemoteKots(), Date.now());
    if (slips.length === 0) return;
    markPrinted(slips.map((s) => s.kot));
    const width = savedPaperWidth();
    print(
      slips.map((s, i) => (
        <div key={i} style={i < slips.length - 1 ? { breakAfter: 'page' } : {}}>
          <KotSlip
            kot={s.kot}
            order={s.order}
            outletName={outletName}
            {...(s.change ? { change: s.change } : {})}
            width={width}
          />
        </div>
      )),
      width,
    );
  }, [kotPrinter, othersPrint, printerBusy, running.live, device.id, outletName, print]);

  /** Sends what's new to the kitchen. Returns the bill as it now stands. */
  const sendToKitchen = async (from: Cart, printSlip = kotPrinter): Promise<Cart> => {
    const sent = await sendKot(kotContext, from, activeKots);
    setScreenKots((list) => [...list.filter((k) => k.orderId === sent.kot.orderId), sent.kot]);
    if (printSlip) printKot(sent.kot, from);
    toast({ title: `KOT ${String(sent.kot.seq)} sent`, tone: 'success' });
    sync.kick();
    running.refresh();
    return sent.cart;
  };

  /** KOT buttons: send (printing a slip or not), then park the order under Running. */
  const sendAndPark = async (printSlip: boolean) => {
    if (!context || unsentItems(cart).length === 0) return;
    await sendToKitchen(cart, printSlip);
    setBillOpen(false);
    setScreenKots([]);
    dispatch({ type: 'reset' });
    if (!takesPayments && tables.length > 0) setTablesOpen(true);
  };

  const tables = context?.tables ?? [];
  // A captain starts at the tables.
  const [tablesOpen, setTablesOpen] = useState(!takesPayments && tables.length > 0);
  /** The table map opened from Shift on the bill. */
  const [shifting, setShifting] = useState(false);
  /** This outlet's dine-in table on the bill, or null. */
  const tableNow = cart.orderType === 'dine_in' ? cart.table.trim() || null : null;
  /** A bill with a table but nothing sent yet waits on its table, not under Held. */
  const waitsOnTable = !cart.orderId && tableNow !== null && tables.length > 0;

  /** Puts away what's on screen: with its running order, on its table, or under Held. */
  const putAway = async () => {
    if (cart.orderId) await saveRunning(kotContext, cart, activeKots, onScreen?.header);
    else if (cart.lines.length === 0) return;
    else if (waitsOnTable) await saveOnTable(kotContext, cart);
    else hold();
  };

  /** A free table: the bill on screen goes there if it has no table yet, else a new one starts. */
  const startAtTable = async (table: string) => {
    if (tableNow === null && !cart.channel && (!cart.orderId || cart.orderType === 'dine_in')) {
      dispatch({ type: 'restore', cart: { ...cart, orderType: 'dine_in', table } });
    } else {
      await putAway();
      setScreenKots([]);
      dispatch({ type: 'restore', cart: { ...EMPTY_CART, orderType: 'dine_in', table } });
      running.refresh();
      sync.kick();
    }
    setTablesOpen(false);
  };

  /** An order as it is this moment, with what's been changed on screen. */
  const orderNow = (entry: RunningEntry) =>
    entry.id === cart.orderId ? { ...entry, cart, kots: activeKots } : entry;

  const moveTable = async (entry: RunningEntry, table: string) => {
    const now = orderNow(entry);
    const moved: Cart = { ...now.cart, orderType: 'dine_in', table };
    await saveRunning(kotContext, moved, now.kots, now.header);
    if (entry.id === cart.orderId) dispatch({ type: 'restore', cart: moved });
    toast({ title: `${runningLabel(entry.header)} moved to Table ${table}`, tone: 'success' });
    running.refresh();
    sync.kick();
  };

  const joinTables = async (from: RunningEntry, into: RunningEntry) => {
    if (from.advancePaise > 0) {
      toast({
        title: `${runningLabel(from.header)} has an advance on it`,
        description: `Join ${runningLabel(into.header)} into it instead, so the advance stays.`,
        tone: 'danger',
      });
      return;
    }
    const joined = await joinOrders(kotContext, orderNow(from), orderNow(into));
    if (cart.orderId === from.id || cart.orderId === into.id) {
      setScreenKots(joined.kots);
      dispatch({ type: 'restore', cart: joined.cart });
    }
    toast({
      title: `${runningLabel(from.header)} is now on ${runningLabel(into.header)}’s bill`,
      tone: 'success',
    });
    running.refresh();
    sync.kick();
  };

  const resumeRunning = async (entry: RunningEntry) => {
    setTablesOpen(false);
    if (entry.id === cart.orderId) return;
    await putAway();
    if (entry.elsewhere) await saveRunning(kotContext, entry.cart, entry.kots, entry.header);
    setScreenKots(entry.kots);
    dispatch({ type: 'restore', cart: entry.cart });
    setRunningOpen(false);
    running.refresh();
    sync.kick();
  };

  const openTakeOff = (key: string) => {
    const line = cart.lines.find((l) => l.key === key);
    const sentQty = cart.sent?.[key] ?? 0;
    if (!line || sentQty === 0) return;
    setChange({ kind: 'line', key, name: line.name, sentQty });
  };
  const changeNeedsApproval =
    change?.kind === 'line'
      ? activeKots.some(
          (k) => !k.cancelled && kotNeedsApproval(k) && k.items.some((i) => i.key === change.key),
        )
      : change?.kind === 'order'
        ? activeKots.some((k) => !k.cancelled && kotNeedsApproval(k))
        : false;
  const confirmChange = async (v: {
    qty: number;
    reason: string;
    approvedBy?: { membershipId: string; name: string };
  }) => {
    if (!change) return;
    if (change.kind === 'line') {
      const done = await takeOff(kotContext, cart, activeKots, {
        key: change.key,
        qty: v.qty,
        reason: v.reason,
        ...(v.approvedBy ? { approvedBy: v.approvedBy } : {}),
      });
      setScreenKots((list) => list.map((k) => done.changed.find((c) => c.id === k.id) ?? k));
      dispatch({ type: 'restore', cart: done.cart });
      if (kotPrinter) for (const k of done.changed) printKot(k, cart, k.changes.at(-1));
      toast({ title: `${change.name} taken off the kitchen ticket` });
    } else {
      const cancelled = await cancelRunning(kotContext, cart, activeKots, v.reason, v.approvedBy);
      if (change.refundPaise && cart.orderId && cart.customerPhone.length === 10) {
        await outbox.addReceipt(
          makeReceipt({
            kind: 'refund',
            deviceId: device.id,
            shiftId: drawer.status === 'open' ? drawer.shift.id : null,
            customerPhone: cart.customerPhone,
            orderId: cart.orderId,
            mode: 'cash',
            amountPaise: change.refundPaise,
            note: v.reason,
            by: billedBy,
            now: new Date().toISOString(),
            dayCloseHour: kotContext.dayCloseHour,
            ...openDay(kotContext),
          }),
        );
        if (drawer.status === 'open') drawer.refresh();
      }
      if (kotPrinter) for (const k of cancelled) printKot(k, cart, k.changes.at(-1));
      setScreenKots([]);
      dispatch({ type: 'reset' });
      setBillOpen(false);
      toast({ title: 'Order cancelled', description: 'The kitchen has been told.' });
    }
    setChange(undefined);
    sync.kick();
    running.refresh();
  };
  /** Pay, once any discount above the cashier's limit has a manager's approval. */
  const startPay = () => {
    if (cart.lines.length === 0 || !takesPayments) return;
    if (cart.channel) setSavingOnline(true);
    else if (needsApproval) setApproving(true);
    else setPaying(true);
  };
  const [billOpen, setBillOpen] = useState(false); // phone: the bill as a bottom sheet
  const searchRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchItems(shown.items, search), [shown.items, search]);
  const items = search
    ? results
    : category === ALL
      ? shown.items
      : shown.items.filter((i) => i.categoryId === category);
  const heading = search
    ? `Results for “${search.trim()}”`
    : category === ALL
      ? 'All items'
      : (menu.categories.find((c) => c.id === category)?.name ?? '');

  const addPlain = (item: MenuItem) => {
    if (!item.available) return;
    if (needsSize(item)) {
      setOptionsFor(item);
      return;
    }
    dispatch({
      type: 'add',
      line: {
        itemId: item.id,
        name: item.name,
        modifiers: [],
        unitPaise: item.pricePaise,
        taxRateBp: item.taxRateBp,
      },
    });
  };

  /** A loyalty reward's free item, on this bill at ₹0 (its recipe still comes out of stock). */
  const addReward = (r: Redeemed): boolean => {
    const item = menu.items.find((i) => i.id === r.reward.itemId);
    if (!item) return false;
    const size = item.variants.find((v) => v.available) ?? item.variants[0];
    dispatch({
      type: 'add',
      line: {
        itemId: item.id,
        name: item.name,
        ...(size ? { variant: { id: size.id, name: size.name } } : {}),
        modifiers: [],
        unitPaise: 0,
        taxRateBp: item.taxRateBp,
        note: 'Loyalty reward',
        reward: { id: r.id, code: r.code },
      },
    });
    return true;
  };

  /** Taking a free reward line off an unpaid bill gives the customer their code back. */
  const cartDispatch = (action: CartAction) => {
    const gone =
      action.type === 'clear'
        ? cart.lines
        : action.type === 'remove' ||
            (action.type === 'decrement' && cart.lines.find((l) => l.key === action.key)?.qty === 1)
          ? cart.lines.filter((l) => l.key === action.key)
          : [];
    for (const l of gone) {
      if (l.reward && (cart.sent?.[l.key] ?? 0) === 0) {
        unredeemReward(db, l.reward.id, outletId).catch(() => {
          toast({
            title: `Couldn’t give code ${l.reward?.code ?? ''} back`,
            description: 'Check the internet. The reward stays used until then.',
            tone: 'danger',
          });
        });
      }
    }
    dispatch(action);
  };

  /**
   * The X on an item card: every line of that item comes off the bill. What the kitchen already
   * has a ticket for stays, because that comes off only through the ticket, with a reason.
   */
  const removeAll = (item: MenuItem) => {
    const lines = cart.lines.filter((l) => l.itemId === item.id);
    for (const l of lines) cartDispatch({ type: 'remove', key: l.key });
    const kept = lines.reduce((sum, l) => sum + (cart.sent?.[l.key] ?? 0), 0);
    if (kept > 0) {
      toast({
        title: `${String(kept)} ${item.name} already sent to the kitchen`,
        description: 'Take those off from the bill with the minus button, with a reason.',
      });
    }
  };

  const addWithOptions = (item: MenuItem, choice: OptionsChoice) => {
    const base = choice.variant?.pricePaise ?? item.pricePaise;
    dispatch({
      type: 'add',
      line: {
        itemId: item.id,
        name: item.name,
        ...(choice.variant
          ? { variant: { id: choice.variant.id, name: choice.variant.name } }
          : {}),
        modifiers: choice.modifiers,
        unitPaise: base + choice.modifiers.reduce((s, m) => s + m.pricePaise, 0),
        taxRateBp: item.taxRateBp,
      },
    });
    setOptionsFor(undefined);
  };

  // Keyboard: "/" finds an item, Enter adds the top result (or opens Pay when not searching).
  const overlayOpen =
    paying ||
    savingOnline ||
    drawerOpen ||
    discountOpen ||
    approving ||
    lineKeyOpen !== undefined ||
    heldOpen ||
    billOpen ||
    billsOpen ||
    paidBill !== undefined ||
    splitting ||
    counterOpen ||
    splitBills !== undefined ||
    runningOpen ||
    tablesOpen ||
    change !== undefined ||
    optionsFor !== undefined;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (overlayOpen) return;
      const typing = (event.target as HTMLElement | null)?.closest('input, textarea');
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === 'Enter' && !typing && takesPayments && cart.lines.length > 0) {
        if (cart.channel) setSavingOnline(true);
        else if (needsApproval) setApproving(true);
        else setPaying(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [overlayOpen, cart.lines.length, cart.channel, needsApproval, takesPayments]);

  const addTopResult = () => {
    const top = results[0];
    if (!top) return;
    addPlain(top);
    setSearch('');
  };

  // Paid: number the bill on this device and queue it, in one step. It syncs in the background.
  const paid = async (payments: PaymentPart[], extras: PaidExtras = {}) => {
    if (!context) return;
    const shiftId = drawer.status === 'open' ? drawer.shift.id : undefined;
    // A due puts the customer typed at payment on the bill.
    const forBill: Cart = extras.customer
      ? {
          ...cart,
          customerPhone: extras.customer.phone,
          customerName: extras.customer.name,
        }
      : cart;
    // With KOTs on, whatever the kitchen hasn't had yet goes on a ticket with the bill.
    // A bill made again with changes was already made in the kitchen: no new ticket.
    const billCart =
      kitchenOn && !forBill.replacesOrderId && unsentItems(forBill).length > 0
        ? await sendToKitchen(forBill)
        : forBill;
    const now = new Date().toISOString();
    // The advance was more than the bill: what was handed back comes out of the drawer.
    if (extras.giveBack && billCart.orderId && billCart.customerPhone.length === 10) {
      await outbox.addReceipt(
        makeReceipt({
          kind: 'refund',
          deviceId: device.id,
          shiftId: shiftId ?? null,
          customerPhone: billCart.customerPhone,
          orderId: billCart.orderId,
          mode: extras.giveBack.mode,
          amountPaise: extras.giveBack.paise,
          note: 'Advance more than the bill',
          by: billedBy,
          now,
          dayCloseHour: context.org.dayCloseHour,
          ...openDay(kotContext),
        }),
      );
    }
    const stored = await outbox.addBill(device.id, financialYear(now), (seq) =>
      buildOrder({
        cart: billCart,
        totals,
        tax,
        payments,
        device: { id: device.id, code: device.code },
        outlet: { id: context.outlet.id, code: context.outlet.code },
        billedBy,
        ...(shiftId ? { shiftId } : {}),
        seq,
        now,
        dayCloseHour: context.org.dayCloseHour,
        ...openDay(kotContext),
      }),
    );
    if (billCart.orderId) {
      await markBilled(kotContext, billCart, activeKots);
      running.refresh();
    }
    setPaying(false);
    setPayExtra(undefined);
    setSavingOnline(false);
    setBillOpen(false);
    setScreenKots([]);
    dispatch({ type: 'reset' });
    setPaidBill(stored);
    sync.kick();
    // Their visit count changes once this bill syncs.
    void queryClient.invalidateQueries({ queryKey: ['customer-glance'] });
    if (drawer.status === 'open') drawer.refresh();
  };

  // The customer's screen follows along: the bill, then a thank you.
  const orgName = context?.org.name ?? outletName;
  useEffect(() => {
    const done = splitBills ?? (paidBill ? [paidBill] : undefined);
    let view: CustomerView = { kind: 'idle' };
    const online = done?.some((b) => b.payload.channel) ?? cart.channel !== undefined;
    if (online) {
      // Nobody at the counter is paying for it.
      view = { kind: 'idle' };
    } else if (done && context) {
      const cash =
        done.length === 1 ? done[0]?.payload.payments.find((p) => p.tenderedPaise) : undefined;
      // Split bills are rated from their own receipts.
      const rate = done.length === 1 && done[0] ? feedbackUrl(done[0].payload, context) : undefined;
      view = {
        kind: 'paid',
        totalPaise: done.reduce((sum, b) => sum + b.payload.totals.totalPaise, 0),
        changePaise: cash?.tenderedPaise ? cash.tenderedPaise - cash.amountPaise : 0,
        ...(rate ? { feedbackUrl: rate } : {}),
        // Their number is on the bill: the stamp QR (if this counter shows one) can stamp them.
        ...(done.some((b) => b.payload.customerPhone) ? { stamp: true } : {}),
      };
    } else if (cart.lines.length > 0) {
      view = {
        kind: 'bill',
        lines: cart.lines.map((l) => ({
          name: l.name,
          detail: [l.variant?.name, ...l.modifiers.map((m) => m.name)].filter(Boolean).join(', '),
          qty: l.qty,
          amountPaise: l.unitPaise * l.qty,
        })),
        discountPaise: totals.discountPaise,
        totalPaise: totals.totalPaise,
      };
    }
    showCustomer({ name: orgName, outlet: outletName }, view);
  }, [cart.lines, cart.channel, totals, paidBill, splitBills, context, orgName, outletName]);
  // Locked or left: nothing of the last bill stays up.
  useEffect(
    () => () => {
      showCustomer({ name: orgName, outlet: outletName }, { kind: 'idle' });
    },
    [orgName, outletName],
  );

  /** A table split by person: every bill numbered and queued together. */
  const paidSplit = async (parts: SplitPart[]) => {
    if (!context) return;
    const shiftId = drawer.status === 'open' ? drawer.shift.id : undefined;
    // One ticket for whatever the kitchen hasn't had, not one per person.
    const whole =
      kitchenOn && !cart.replacesOrderId && unsentItems(cart).length > 0
        ? await sendToKitchen(cart)
        : cart;
    const now = new Date().toISOString();
    const stored = await outbox.addBills(
      device.id,
      financialYear(now),
      parts.map((part, i) => (seq: number) => {
        const partTotals = cartTotals(part.cart, tax);
        return buildOrder({
          // The first bill is the order the kitchen knows.
          cart: i === 0 && whole.orderId ? { ...part.cart, orderId: whole.orderId } : part.cart,
          totals: partTotals,
          tax,
          payments: [{ mode: part.mode, amountPaise: partTotals.totalPaise }],
          device: { id: device.id, code: device.code },
          outlet: { id: context.outlet.id, code: context.outlet.code },
          billedBy,
          ...(shiftId ? { shiftId } : {}),
          seq,
          now,
          dayCloseHour: context.org.dayCloseHour,
          ...openDay(kotContext),
        });
      }),
    );
    if (whole.orderId) {
      await markBilled(kotContext, whole, activeKots);
      running.refresh();
    }
    setSplitting(false);
    setBillOpen(false);
    setScreenKots([]);
    dispatch({ type: 'reset' });
    setSplitBills(stored);
    sync.kick();
    void queryClient.invalidateQueries({ queryKey: ['customer-glance'] });
    if (drawer.status === 'open') drawer.refresh();
  };

  /** The bill as it stands, for a customer who asks before paying. No number until payment. */
  const printBill = () => {
    if (!context || cart.lines.length === 0) return;
    const width = savedPaperWidth();
    const bill = draftBill({
      cart,
      totals,
      tax,
      device: { id: device.id, code: device.code },
      outlet: { id: context.outlet.id, code: context.outlet.code },
      billedBy,
      now: new Date().toISOString(),
      dayCloseHour: context.org.dayCloseHour,
      ...openDay(kotContext),
    });
    print(<Receipt bill={bill} context={context} unpaid width={width} />, width);
  };

  const panel = (className: string, showTitle = true) => (
    <BillPanel
      cart={cart}
      dispatch={cartDispatch}
      totals={totals}
      count={count}
      {...(takesPayments ? { onPay: startPay } : {})}
      customer={customer.data}
      {...(payExtra ? { payChoice: payExtra } : {})}
      onPayChoice={(choice) => {
        if (choice === 'cashupi' || choice === 'due') setPayExtra(choice);
        else {
          setPayExtra(undefined);
          if (choice !== 'split') dispatch({ type: 'paymentMode', value: choice });
        }
      }}
      {...(customerDue.data && customerDue.data.balancePaise > 0
        ? {
            owes: {
              paise: customerDue.data.balancePaise,
              onClear: () => {
                setDuesStart(undefined);
                setDuesOpen(true);
              },
            },
          }
        : {})}
      onLineOptions={setLineKeyOpen}
      {...(takesPayments
        ? {
            onDiscount: () => {
              setDiscountOpen(true);
            },
          }
        : {})}
      {...(context && takesPayments
        ? {
            onAdvance: () => {
              setAdvanceOpen(true);
            },
          }
        : {})}
      {...(cart.orderId
        ? {
            onCancelOrder: () => {
              setChange({
                kind: 'order',
                label: onScreen ? runningLabel(onScreen.header) : 'this order',
                sent: activeKots.some((k) => !k.cancelled),
                ...(heldAdvance > 0 ? { refundPaise: heldAdvance } : {}),
              });
            },
          }
        : {})}
      {...(onScreen?.header.scheduledFor || heldAdvance > 0
        ? {
            orderNote: [
              onScreen?.header.scheduledFor
                ? `Collect ${collectAt.format(new Date(onScreen.header.scheduledFor))}`
                : null,
              heldAdvance > 0 ? `${formatINR(heldAdvance)} advance paid` : null,
              onScreen?.header.note ?? null,
            ]
              .filter(Boolean)
              .join(' · '),
          }
        : {})}
      onHold={() => {
        setBillOpen(false);
        if (cart.orderId) {
          void saveRunning(kotContext, cart, activeKots).then(() => {
            running.refresh();
            sync.kick();
          });
          setScreenKots([]);
          dispatch({ type: 'reset' });
          toast({ title: 'Order parked', description: 'Find it under Kitchen in the top bar.' });
          return;
        }
        if (waitsOnTable) {
          void saveOnTable(kotContext, cart).then(() => {
            running.refresh();
            sync.kick();
          });
          dispatch({ type: 'reset' });
          toast({ title: `Kept on Table ${tableNow}`, description: 'Find it under Tables.' });
          return;
        }
        hold();
        toast({ title: 'Bill held', description: 'Find it under Held in the top bar.' });
      }}
      showTitle={showTitle}
      title={
        onScreen
          ? `${runningLabel(onScreen.header)} · ${onScreen.kots
              .filter((k) => !k.cancelled)
              .map((k) => `KOT ${String(k.seq)}`)
              .join(', ')}`
          : cart.orderId
            ? 'Running order'
            : cart.replacesOrderId
              ? 'Billing again with changes'
              : 'New bill'
      }
      {...(kitchenOn
        ? {
            kitchen: {
              onSend: (printSlip: boolean) => void sendAndPark(printSlip),
              onTakeOff: openTakeOff,
              printer: kotPrinter,
              ...(activeKots.some((k) => !k.cancelled)
                ? {
                    onReprint: () => {
                      for (const k of activeKots.filter((x) => !x.cancelled))
                        printKot(k, cart, undefined, true);
                    },
                  }
                : {}),
            },
          }
        : {})}
      {...(context ? { onPrintBill: printBill } : {})}
      {...(tables.length > 0
        ? {
            onPickTable: () => {
              setTablesOpen(true);
            },
            onShiftTable: () => {
              setShifting(true);
              setTablesOpen(true);
            },
          }
        : {})}
      {...(platforms && platforms.length > 0
        ? { platforms: { on: platforms.map((p) => p.platform), onPick: pickChannel } }
        : {})}
      className={className}
    />
  );

  const frame = { outletName, deviceCode: device.code, staff, endAction, banner };
  const printSlip = (day: { shift: StoredShift; summary: ShiftSummary }) => {
    const width = savedPaperWidth();
    print(
      <DaySlip
        shift={day.shift}
        summary={day.summary}
        orgName={context?.org.name ?? ''}
        outletName={outletName}
        deviceCode={device.code}
        width={width}
      />,
      width,
    );
  };

  if (closedDay) {
    return (
      <>
        <DayClosed
          {...frame}
          shift={closedDay.shift}
          summary={closedDay.summary}
          onPrint={() => {
            printSlip(closedDay);
          }}
          onDone={() => {
            setClosedDay(undefined);
          }}
        />
        {portal}
      </>
    );
  }
  const lock = counterStock.data?.lock;
  if (lock) {
    return (
      <div className="grid min-h-dvh place-items-center bg-canvas px-6">
        <section
          aria-label="Outlet locked"
          className="flex max-w-md flex-col items-center gap-4 text-center"
        >
          <span className="grid size-16 place-items-center rounded-full bg-danger-soft text-danger">
            <Icon icon={Lock} size={30} />
          </span>
          <h1 className="font-display text-2xl font-semibold">Billing is locked at {outletName}</h1>
          <p className="text-ink-2">
            {lock.by ?? 'The owner'} locked this outlet {ago(lock.at)}. Bills can&rsquo;t be made
            here until the owner unlocks it.
          </p>
          {lock.note ? <p className="rounded-md bg-sunken px-4 py-3">{lock.note}</p> : null}
          <Button
            size="lg"
            busy={counterStock.isFetching}
            onClick={() => void counterStock.refetch()}
          >
            Check again
          </Button>
        </section>
      </div>
    );
  }
  if (drawer.status === 'loading') {
    return <div className="grid min-h-dvh place-items-center text-ink-2">Opening the drawer…</div>;
  }
  if (drawer.status === 'none') {
    return (
      <StartDay
        {...frame}
        onStart={drawer.start}
        {...(drawer.lastCountedPaise === undefined
          ? {}
          : { lastCountedPaise: drawer.lastCountedPaise })}
        {...(drawer.lastCount === undefined ? {} : { lastCount: drawer.lastCount })}
        {...(personalDrawer
          ? {
              onNoDrawer: () => {
                personalDrawer.onChange(false);
              },
            }
          : {})}
      />
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      <TopBar
        outletName={outletName}
        deviceCode={device.code}
        sync={sync}
        {...(takesPayments
          ? {
              onOpenBills: () => {
                setBillsOpen(true);
              },
            }
          : {})}
        search={search}
        onSearch={setSearch}
        onSearchEnter={addTopResult}
        searchRef={searchRef}
        heldCount={held.length}
        onOpenHeld={() => {
          setHeldOpen(true);
        }}
        runningCount={running.entries.length}
        onOpenRunning={() => {
          setRunningOpen(true);
        }}
        {...(tables.length > 0
          ? {
              onOpenTables: () => {
                setTablesOpen(true);
              },
            }
          : {})}
        {...((cups.data?.cups.length ?? 0) > 0
          ? {
              onOpenCups: () => {
                setCupsOpen(true);
              },
            }
          : {})}
        {...(counterStock.data &&
        (counterStock.data.incoming.length > 0 || counterStock.data.runningLow.length > 0)
          ? {
              onOpenStockIn: () => {
                void counterStock.refetch();
                setStockInOpen(true);
              },
              stockInCount: counterStock.data.incoming.length,
              stockRunningLow: counterStock.data.runningLow.length > 0,
            }
          : {})}
        {...(context && takesPayments
          ? {
              onOpenDues: () => {
                setDuesStart(undefined);
                setDuesOpen(true);
              },
            }
          : {})}
        {...(stamps.on && takesPayments
          ? {
              onOpenStamps: () => {
                setStampsOpen(true);
              },
              stampsWaiting: stamps.waiting.length,
            }
          : {})}
        {...(drawer.status === 'open'
          ? {
              onOpenDrawer: () => {
                drawer.refresh();
                setDrawerView('summary');
                setDrawerOpen(true);
              },
              onCloseDay: () => {
                drawer.refresh();
                setDrawerView('close');
                setDrawerOpen(true);
              },
            }
          : {})}
        staff={staff}
        onOpenCounter={() => {
          setCounterOpen(true);
        }}
        endAction={endAction}
      />
      {banner}
      {staleDay ? (
        <div
          role="status"
          className={cx(
            'flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-3 py-1.5 text-sm text-ink',
            forgotten ? 'bg-danger-soft' : 'bg-warning-soft',
          )}
        >
          <span className="min-w-0 flex-1">
            {forgotten
              ? `${dayName.format(new Date(`${staleDay}T12:00:00+05:30`))} was never closed. New bills go on today; close that day to count the cash.`
              : `Still on ${dayName.format(new Date(`${staleDay}T12:00:00+05:30`))}. Bills go on that day until you close it.`}
          </span>
          <button
            type="button"
            onClick={() => {
              if (drawer.status === 'open') drawer.refresh();
              setDrawerView('close');
              setDrawerOpen(true);
            }}
            className="h-12 rounded-md px-3 font-medium underline underline-offset-2 active:bg-ink/5"
          >
            Close the day
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1">
        <CategoryRail
          categories={menu.categories}
          items={shown.items}
          value={category}
          onChange={(id) => {
            setCategory(id);
            setSearch('');
          }}
        />
        <div className="flex min-w-0 flex-1 flex-col">
          <CategoryChips
            categories={menu.categories}
            value={category}
            onChange={(id) => {
              setCategory(id);
              setSearch('');
            }}
          />
          <ItemGrid
            items={items}
            heading={heading}
            cart={cart}
            onAdd={addPlain}
            onOptions={setOptionsFor}
            onRemoveAll={removeAll}
          />
        </div>
        {panel('hidden w-[380px] shrink-0 border-l border-line md:flex lg:w-[400px]')}
      </div>

      {/* Phone: the bill lives in a bottom sheet behind this bar. */}
      <div className="shrink-0 border-t border-line bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
        <Button
          variant={count > 0 ? 'accent' : 'secondary'}
          size="lg"
          className="w-full justify-between"
          onClick={() => {
            setBillOpen(true);
          }}
        >
          <span>{count > 0 ? `${count} ${count === 1 ? 'item' : 'items'}` : 'Bill is empty'}</span>
          <span className="num">
            {count > 0 ? `${formatINR(totals.totalPaise)} · View bill` : 'View bill'}
          </span>
        </Button>
      </div>
      <Sheet open={billOpen} onOpenChange={setBillOpen}>
        <SheetContent title="New bill" className="h-[92dvh]">
          {panel('-mx-4 -my-3 h-full', false)}
        </SheetContent>
      </Sheet>

      <OptionsDialog
        item={optionsFor}
        groups={shown.modifierGroups}
        onClose={() => {
          setOptionsFor(undefined);
        }}
        onConfirm={addWithOptions}
      />
      <LineDialog
        line={cart.lines.find((l) => l.key === lineKeyOpen)}
        discounts={takesPayments}
        onClose={() => {
          setLineKeyOpen(undefined);
        }}
        onSave={({ note, discount }) => {
          if (!lineKeyOpen) return;
          dispatch({ type: 'lineNote', key: lineKeyOpen, note });
          dispatch({ type: 'lineDiscount', key: lineKeyOpen, discount });
          setLineKeyOpen(undefined);
        }}
        onRemove={() => {
          if (lineKeyOpen && (cart.sent?.[lineKeyOpen] ?? 0) > 0) openTakeOff(lineKeyOpen);
          else if (lineKeyOpen) cartDispatch({ type: 'remove', key: lineKeyOpen });
          setLineKeyOpen(undefined);
        }}
      />
      <DiscountDialog
        open={discountOpen}
        presets={context?.discountPresets ?? []}
        current={cart.billDiscount}
        basePaise={cart.lines.reduce(
          (sum, l) =>
            sum +
            l.unitPaise * l.qty -
            (l.discount ? discountAmount(l.discount, l.unitPaise * l.qty) : 0),
          0,
        )}
        onClose={() => {
          setDiscountOpen(false);
        }}
        onApply={(value) => {
          dispatch({ type: 'billDiscount', value });
          setDiscountOpen(false);
        }}
      />
      <ApproveDiscountDialog
        open={approving}
        discountPaise={totals.discountPaise}
        itemTotalPaise={totals.itemTotalPaise}
        approvers={approvers}
        onClose={() => {
          setApproving(false);
        }}
        onApproved={(approver) => {
          dispatch({ type: 'discountApproval', approver });
          setApproving(false);
          setPaying(true);
        }}
      />
      <PayDialog
        open={paying}
        totalPaise={totals.totalPaise}
        initialMode={payExtra ?? cart.paymentMode}
        upi={
          context?.outlet.upiVpa
            ? { vpa: context.outlet.upiVpa, payeeName: context.org.name }
            : undefined
        }
        advancePaise={heldAdvance}
        customer={{
          phone: cart.customerPhone,
          name: cart.customerName ?? customer.data?.name ?? '',
        }}
        onClose={() => {
          setPaying(false);
        }}
        onPaid={(p, extras) => {
          paid(p, extras).catch((e: unknown) => {
            toast({
              title: 'Couldn’t save the bill',
              description: e instanceof Error ? e.message : '',
              tone: 'danger',
            });
          });
        }}
        {...(count > 1 && heldAdvance === 0
          ? {
              onSplit: () => {
                setPaying(false);
                setSplitting(true);
              },
            }
          : {})}
      />
      <OnlineOrderDialog
        open={savingOnline}
        cart={cart}
        totalPaise={totals.totalPaise}
        deviceId={device.id}
        onOrderId={(value) => {
          dispatch({ type: 'channelOrderId', value });
        }}
        onClose={() => {
          setSavingOnline(false);
        }}
        onSave={() => void paid([{ mode: 'online', amountPaise: totals.totalPaise }])}
      />
      <SplitBillDialog
        open={splitting}
        cart={cart}
        tax={tax}
        upi={
          context?.outlet.upiVpa
            ? { vpa: context.outlet.upiVpa, payeeName: context.org.name }
            : undefined
        }
        onClose={() => {
          setSplitting(false);
        }}
        onPaid={(parts) => void paidSplit(parts)}
      />
      {stamps.on ? (
        <StampsSheet
          open={stampsOpen}
          orgId={menu.orgId}
          outletId={outletId}
          waiting={stamps.waiting}
          failed={stamps.failed}
          onReward={addReward}
          onClose={() => {
            setStampsOpen(false);
          }}
        />
      ) : null}
      {context ? (
        <DuesSheet
          open={duesOpen}
          orgId={menu.orgId}
          startPhone={duesStart?.phone ?? cart.customerPhone}
          {...(duesStart ? { startAmountPaise: duesStart.amountPaise } : {})}
          device={device}
          shiftId={drawer.status === 'open' ? drawer.shift.id : undefined}
          by={billedBy}
          dayCloseHour={context.org.dayCloseHour}
          businessDay={openBusinessDay}
          onClose={() => {
            setDuesOpen(false);
          }}
          onReceived={() => {
            sync.kick();
            if (drawer.status === 'open') drawer.refresh();
          }}
        />
      ) : null}
      <AdvanceDialog
        open={advanceOpen}
        totalPaise={totals.totalPaise}
        customer={{
          phone: cart.customerPhone,
          name: cart.customerName ?? customer.data?.name ?? '',
        }}
        upi={
          context?.outlet.upiVpa
            ? { vpa: context.outlet.upiVpa, payeeName: context.org.name }
            : undefined
        }
        onClose={() => {
          setAdvanceOpen(false);
        }}
        onSave={(advance) => {
          void saveAdvanceOrder(kotContext, cart, activeKots, {
            ...advance,
            ...(drawer.status === 'open' ? { shiftId: drawer.shift.id } : {}),
          }).then(() => {
            setAdvanceOpen(false);
            setBillOpen(false);
            setScreenKots([]);
            dispatch({ type: 'reset' });
            running.refresh();
            sync.kick();
            if (drawer.status === 'open') drawer.refresh();
            toast({
              title: 'Advance order saved',
              description: `Collect ${collectAt.format(new Date(advance.scheduledFor))}. Find it under Kitchen.`,
              tone: 'success',
            });
          });
        }}
      />
      {context ? (
        <>
          <PaidSheet
            bill={paidBill}
            context={context}
            onNext={() => {
              setPaidBill(undefined);
            }}
          />
          <SplitPaidSheet
            bills={splitBills}
            context={context}
            onNext={() => {
              setSplitBills(undefined);
            }}
          />
          <BillsSheet
            open={billsOpen}
            orgId={menu.orgId}
            device={device}
            syncKey={`${String(sync.queued)}:${String(sync.failed)}`}
            context={context}
            approvers={approvers}
            {...(selfApprover ? { self: selfApprover } : {})}
            onClose={() => {
              setBillsOpen(false);
            }}
            onChanged={() => {
              sync.kick();
              if (drawer.status === 'open') drawer.refresh();
            }}
            onRebill={(bill) => {
              // Whatever was on screen waits under Held.
              if (cart.orderId) void saveRunning(kotContext, cart, activeKots);
              else if (cart.lines.length > 0) hold();
              setScreenKots([]);
              dispatch({ type: 'restore', cart: cartFromBill(bill) });
              setBillsOpen(false);
            }}
            {...(takesPayments
              ? {
                  onClearDue: (phone: string, amountPaise: number) => {
                    setBillsOpen(false);
                    setDuesStart({ phone, amountPaise });
                    setDuesOpen(true);
                  },
                }
              : {})}
          />
        </>
      ) : null}
      {drawer.status === 'open' ? (
        <DrawerSheet
          key={drawerView}
          initialView={drawerView}
          open={drawerOpen}
          shift={drawer.shift}
          summary={drawer.summary}
          onClose={() => {
            setDrawerOpen(false);
          }}
          onMove={async (movement) => {
            await drawer.move(movement);
            sync.kick();
          }}
          onCloseDay={async (counted) => {
            await drawer.close(counted, (day) => {
              setDrawerOpen(false);
              setClosedDay(day);
            });
            sync.kick();
          }}
        />
      ) : null}
      <Dialog
        open={staleDay !== undefined && !askedStale && !drawerOpen}
        onOpenChange={(next) => {
          if (!next) setAskedStale(true);
        }}
      >
        <DialogContent
          title={`${staleDay ? dayName.format(new Date(`${staleDay}T12:00:00+05:30`)) : ''} is still open`}
          description={
            forgotten
              ? 'This counter never closed that day. New bills go on today, but its cash still needs counting.'
              : 'This counter hasn’t closed that day yet. Bills go on it until you close it.'
          }
          footer={
            <>
              <Button
                variant="ghost"
                onClick={() => {
                  setAskedStale(true);
                }}
              >
                Later
              </Button>
              <Button
                variant="primary"
                size="lg"
                onClick={() => {
                  setAskedStale(true);
                  if (drawer.status === 'open') drawer.refresh();
                  setDrawerView('close');
                  setDrawerOpen(true);
                }}
              >
                Close that day now
              </Button>
            </>
          }
        />
      </Dialog>
      {portal}
      {context ? (
        <>
          <TableMapDialog
            open={tablesOpen}
            tables={tables}
            entries={running.entries}
            currentId={cart.orderId}
            onClose={() => {
              setTablesOpen(false);
              setShifting(false);
            }}
            onFree={(table) => void startAtTable(table)}
            onResume={(entry) => void resumeRunning(entry)}
            onMove={(entry, table) => {
              void moveTable(entry, table);
              if (shifting) {
                setShifting(false);
                setTablesOpen(false);
              }
            }}
            onJoin={(from, into) => {
              void joinTables(from, into);
              if (shifting) {
                setShifting(false);
                setTablesOpen(false);
              }
            }}
            {...(shifting && onScreen ? { shiftFrom: onScreen } : {})}
            {...(shifting && !onScreen && tableNow
              ? {
                  shiftScreen: {
                    label: `Table ${tableNow}`,
                    onPick: (table: string) => {
                      dispatch({ type: 'table', value: table });
                      toast({ title: `Moved to Table ${table}`, tone: 'success' });
                      setShifting(false);
                      setTablesOpen(false);
                    },
                  },
                }
              : {})}
          />
          <RunningSheet
            open={runningOpen}
            outletName={outletName}
            {...(kitchenOn && onOpenLive ? { onOpenKitchenScreen: onOpenLive } : {})}
            entries={running.entries}
            currentId={cart.orderId}
            deviceId={device.id}
            onClose={() => {
              setRunningOpen(false);
            }}
            onResume={(entry) => void resumeRunning(entry)}
            printing={kotPrinter}
            onPrintingChange={(on) => {
              setKotPrinter(on);
              setPrintsKots(on);
            }}
            printingOthers={othersPrint}
            onPrintingOthersChange={(on) => {
              setPrintsRemoteKots(on, running.live ?? []);
              setOthersPrint(on);
            }}
            onPrintKots={(entry) => {
              for (const k of entry.kots.filter((x) => !x.cancelled))
                printKot(k, entry.cart, undefined, true);
            }}
          />
          <KitchenChangeDialog
            change={change}
            needsApproval={changeNeedsApproval}
            approvers={approvers}
            {...(selfApprover ? { self: selfApprover } : {})}
            onClose={() => {
              setChange(undefined);
            }}
            onConfirm={(v) => void confirmChange(v)}
          />
        </>
      ) : null}
      <StockInSheet
        open={stockInOpen}
        outletId={outletId}
        device={cupDevice}
        byName={billedBy.name}
        onClose={() => {
          setStockInOpen(false);
        }}
      />
      <CupsSheet
        open={cupsOpen}
        outletId={outletId}
        device={cupDevice}
        by={billedBy}
        onClose={() => {
          setCupsOpen(false);
        }}
      />
      <CounterSheet
        open={counterOpen}
        deviceCode={device.code}
        outletId={outletId}
        staffName={staff.name}
        {...(personalDrawer ? { drawer: personalDrawer } : {})}
        onClose={() => {
          setCounterOpen(false);
        }}
      />
      <HeldSheet
        open={heldOpen}
        held={held}
        onClose={() => {
          setHeldOpen(false);
        }}
        onResume={(id) => {
          resume(id);
          setHeldOpen(false);
        }}
      />
    </div>
  );
}
