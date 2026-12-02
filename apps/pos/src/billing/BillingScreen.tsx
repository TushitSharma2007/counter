import { Button, formatINR, Sheet, SheetContent, toast } from '@repo/ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { TopBar, type TopBarProps } from '../components/TopBar.tsx';
import type { Menu, MenuItem } from '@repo/db';
import {
  buildOrder,
  discountAmount,
  discountNeedsApproval,
  financialYear,
  DEFAULT_TAX,
  type OrderPayload,
  type PaymentPart,
  type ShiftSummary,
} from '@repo/pos-core';
import { lookupCustomer, type StoredBill, type StoredShift } from '@repo/db';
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
import { needsSize, searchItems, useMenu } from './menu-data.ts';
import { ALL, CategoryChips, CategoryRail, ItemGrid } from './Menu.tsx';
import { OptionsDialog, type OptionsChoice } from './OptionsDialog.tsx';
import { PayDialog } from './PayDialog.tsx';
import { useBilling } from './state.ts';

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
}

/**
 * The billing screen (CLAUDE.md §5 item 3): one-handed on a tablet, keyboard-fast on a PC.
 * Used by shared counter tablets and by owners and managers on their own phones.
 */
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
  menu,
}: BillingScreenProps & { menu: Menu }) {
  const context = menu.billing;
  const tax = context
    ? {
        ...DEFAULT_TAX,
        gstScheme: context.org.gstScheme,
        pricesIncludeTax: context.org.pricesIncludeTax,
      }
    : DEFAULT_TAX;
  const sync = useSync({
    deviceId: device.id,
    ...(device.secret ? { secret: device.secret } : {}),
  });
  const { cart, dispatch, totals, count, held, hold, resume } = useBilling(tax);
  const drawer = useDrawer({
    enabled: keepsDrawer,
    deviceId: device.id,
    ...(device.secret ? { secret: device.secret } : {}),
    by: billedBy,
    ...(context ? { dayCloseHour: context.org.dayCloseHour } : {}),
  });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [closedDay, setClosedDay] = useState<{ shift: StoredShift; summary: ShiftSummary }>();
  const { print, portal } = usePrint();
  const [paidBill, setPaidBill] = useState<StoredBill>();
  const [billsOpen, setBillsOpen] = useState(false);

  const [category, setCategory] = useState(ALL);
  const [search, setSearch] = useState('');
  const [optionsFor, setOptionsFor] = useState<MenuItem>();
  const [paying, setPaying] = useState(false);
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
  const needsApproval = !cart.discountApprovedBy && discountNeedsApproval(totals, staff.role);
  /** Pay, once any discount above the cashier's limit has a manager's approval. */
  const startPay = () => {
    if (cart.lines.length === 0) return;
    if (needsApproval) setApproving(true);
    else setPaying(true);
  };
  const [billOpen, setBillOpen] = useState(false); // phone: the bill as a bottom sheet
  const searchRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => searchItems(menu.items, search), [menu.items, search]);
  const items = search
    ? results
    : category === ALL
      ? menu.items
      : menu.items.filter((i) => i.categoryId === category);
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
    drawerOpen ||
    discountOpen ||
    approving ||
    lineKeyOpen !== undefined ||
    heldOpen ||
    billOpen ||
    billsOpen ||
    paidBill !== undefined ||
    optionsFor !== undefined;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (overlayOpen) return;
      const typing = (event.target as HTMLElement | null)?.closest('input, textarea');
      if (event.key === '/' && !typing) {
        event.preventDefault();
        searchRef.current?.focus();
      } else if (event.key === 'Enter' && !typing && cart.lines.length > 0) {
        if (needsApproval) setApproving(true);
        else setPaying(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [overlayOpen, cart.lines.length, needsApproval]);

  const addTopResult = () => {
    const top = results[0];
    if (!top) return;
    addPlain(top);
    setSearch('');
  };

  // Paid: number the bill on this device and queue it, in one step. It syncs in the background.
  const paid = async (payments: PaymentPart[]) => {
    if (!context) return;
    const shiftId = drawer.status === 'open' ? drawer.shift.id : undefined;
    const now = new Date().toISOString();
    const stored = await outbox.addBill(device.id, financialYear(now), (seq) =>
      buildOrder({
        cart,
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
      }),
    );
    setPaying(false);
    setBillOpen(false);
    dispatch({ type: 'clear' });
    setPaidBill(stored);
    sync.kick();
    // Their visit count changes once this bill syncs.
    void queryClient.invalidateQueries({ queryKey: ['customer-glance'] });
    if (drawer.status === 'open') drawer.refresh();
  };

  const panel = (className: string, showTitle = true) => (
    <BillPanel
      cart={cart}
      dispatch={dispatch}
      totals={totals}
      count={count}
      onPay={startPay}
      customer={customer.data}
      onLineOptions={setLineKeyOpen}
      onDiscount={() => {
        setDiscountOpen(true);
      }}
      onHold={() => {
        hold();
        setBillOpen(false);
        toast({ title: 'Bill held', description: 'Find it under Held in the top bar.' });
      }}
      showTitle={showTitle}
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
      />
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-canvas">
      <TopBar
        outletName={outletName}
        deviceCode={device.code}
        sync={sync}
        onOpenBills={() => {
          setBillsOpen(true);
        }}
        search={search}
        onSearch={setSearch}
        onSearchEnter={addTopResult}
        searchRef={searchRef}
        heldCount={held.length}
        onOpenHeld={() => {
          setHeldOpen(true);
        }}
        {...(drawer.status === 'open'
          ? {
              onOpenDrawer: () => {
                drawer.refresh();
                setDrawerOpen(true);
              },
            }
          : {})}
        staff={staff}
        endAction={endAction}
      />
      {banner}

      <div className="flex min-h-0 flex-1">
        <CategoryRail
          categories={menu.categories}
          items={menu.items}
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
        groups={menu.modifierGroups}
        onClose={() => {
          setOptionsFor(undefined);
        }}
        onConfirm={addWithOptions}
      />
      <LineDialog
        line={cart.lines.find((l) => l.key === lineKeyOpen)}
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
          if (lineKeyOpen) dispatch({ type: 'remove', key: lineKeyOpen });
          setLineKeyOpen(undefined);
        }}
      />
      <DiscountDialog
        open={discountOpen}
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
        initialMode={cart.paymentMode}
        upi={
          context?.outlet.upiVpa
            ? { vpa: context.outlet.upiVpa, payeeName: context.org.name }
            : undefined
        }
        onClose={() => {
          setPaying(false);
        }}
        onPaid={(p) => void paid(p)}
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
          <BillsSheet
            open={billsOpen}
            deviceId={device.id}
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
          />
        </>
      ) : null}
      {drawer.status === 'open' ? (
        <DrawerSheet
          open={drawerOpen}
          shift={drawer.shift}
          summary={drawer.summary}
          onClose={() => {
            setDrawerOpen(false);
          }}
          onMove={async (kind, amount, reason) => {
            await drawer.move(kind, amount, reason);
            sync.kick();
          }}
          onCloseDay={async (counted, note) => {
            await drawer.close(counted, note, (day) => {
              setDrawerOpen(false);
              setClosedDay(day);
            });
            sync.kick();
          }}
        />
      ) : null}
      {portal}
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
