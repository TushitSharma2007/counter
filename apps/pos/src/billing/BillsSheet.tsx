import {
  effectivePayments,
  fetchCustomerDue,
  type BillingContext,
  type StoredBill,
} from '@repo/db';
import { channelLabel, type OrderPayload } from '@repo/pos-core';
import {
  Button,
  formatINR,
  Icon,
  Segmented,
  Sheet,
  SheetContent,
  StatusPill,
  toast,
} from '@repo/ui';
import { ArrowLeft, MessageCircle, Printer } from 'lucide-react';
import { useQueries } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { db } from '../lib/db.ts';
import { useOnline } from '../lib/online.ts';
import { duesLeft, type DuePayment } from './dues-left.ts';
import { savedPaperWidth, usePrint } from './print.ts';
import { Receipt } from './Receipt.tsx';
import { whatsAppLink } from './share.ts';
import { SyncProblems } from './SyncProblems.tsx';
import { devicesHere, outbox } from './sync.ts';
import { VoidDialog, type Approver } from './VoidDialog.tsx';
import { ChangePaymentDialog } from './ChangePaymentDialog.tsx';

const time = new Intl.DateTimeFormat('en-IN', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'Asia/Kolkata',
});

function Status({ bill }: { bill: StoredBill }) {
  if (bill.void) {
    return (
      <StatusPill tone={bill.void.status === 'failed' ? 'danger' : 'neutral'} className="!h-6">
        {bill.void.status === 'queued'
          ? 'Void, waiting to sync'
          : bill.void.status === 'failed'
            ? 'Void needs attention'
            : 'Void'}
      </StatusPill>
    );
  }
  if (bill.status === 'failed')
    return (
      <StatusPill tone="danger" className="!h-6">
        Needs attention
      </StatusPill>
    );
  if (bill.status === 'queued')
    return (
      <StatusPill tone="warning" className="!h-6">
        Waiting to sync
      </StatusPill>
    );
  return (
    <StatusPill tone="success" className="!h-6">
      Synced
    </StatusPill>
  );
}

const MODE: Record<string, string> = {
  cash: 'Cash',
  upi: 'UPI',
  card: 'Card',
  due: 'On due',
  advance: 'Advance',
  online: 'Online',
};

/** How a bill was paid, in a word or two: Cash, UPI, Cash + UPI, On due. */
function paidBy(bill: StoredBill): string {
  const modes = [...new Set(effectivePayments(bill).map((p) => p.mode))];
  return modes.map((m) => MODE[m] ?? m).join(' + ') || 'Free';
}

/** What a bill left on due, before anything was paid back. */
function dueOn(bill: StoredBill): number {
  return effectivePayments(bill)
    .filter((p) => p.mode === 'due')
    .reduce((sum, p) => sum + p.amountPaise, 0);
}

/** Bills made on this device: status, reprint, share, void. */
export function BillsSheet({
  open,
  orgId,
  device,
  syncKey,
  context,
  approvers,
  self,
  onClose,
  onChanged,
  onRebill,
  onClearDue,
}: {
  open: boolean;
  orgId: string;
  device: { id: string; code: string; secret?: string };
  /** Changes whenever something syncs or fails, so the list keeps up. */
  syncKey: string;
  context: BillingContext;
  approvers: Approver[];
  self?: Approver;
  onClose: () => void;
  onChanged: () => void;
  /** A voided bill comes back on the counter to be billed again with changes. */
  onRebill?: (bill: OrderPayload) => void;
  /** A bill on due is paid back: opens Dues on the customer's number and what this bill owes. */
  onClearDue?: (phone: string, amountPaise: number) => void;
}) {
  const [bills, setBills] = useState<StoredBill[]>([]);
  const [paidBack, setPaidBack] = useState<DuePayment[]>([]);
  const online = useOnline();
  const [selected, setSelected] = useState<StoredBill>();
  const [voiding, setVoiding] = useState<StoredBill>();
  const [changing, setChanging] = useState<StoredBill>();
  /** Put on due opens the payment change on On due. */
  const [toDue, setToDue] = useState(false);
  /** The list shows every bill, or only the ones still on due. */
  const [onlyDue, setOnlyDue] = useState(false);
  const { print, portal } = usePrint();

  const show = useCallback(({ list, paid }: { list: StoredBill[]; paid: DuePayment[] }) => {
    setBills(list);
    setPaidBack(paid);
    setSelected((current) => (current ? list.find((b) => b.id === current.id) : undefined));
  }, []);

  const { id: deviceId, secret } = device;
  const outletId = context.outlet.id;
  const fetchBills = useCallback(async () => {
    const ids = await devicesHere({ deviceId, ...(secret ? { secret } : {}) });
    const lists = await Promise.all(ids.map((id) => outbox.recent(id, 200)));
    const receipts = await outbox.dueReceipts(ids);
    const paid = receipts.map((r) => ({
      phone: r.receipt.customerPhone,
      amountPaise: r.receipt.amountPaise,
      queued: r.status !== 'synced',
    }));
    const list = lists
      .flat()
      .filter((b) => b.payload.outletId === outletId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .slice(0, 200);
    return { list, paid };
  }, [deviceId, secret, outletId]);
  const load = useCallback(() => fetchBills().then(show), [fetchBills, show]);

  useEffect(() => {
    if (open) fetchBills().then(show, () => undefined);
  }, [open, fetchBills, show, syncKey]);

  // What each bill on due still owes, after what was paid back at any counter.
  const dueRows = useMemo(
    () =>
      bills
        .filter((b) => !b.void && b.payload.customerPhone && dueOn(b) > 0)
        .map((b) => ({
          id: b.id,
          phone: b.payload.customerPhone ?? '',
          duePaise: dueOn(b),
          createdAt: b.createdAt,
        })),
    [bills],
  );
  const phones = [...new Set(dueRows.map((r) => r.phone))].slice(0, 30);
  const balances = useQueries({
    queries: phones.map((phone) => ({
      queryKey: ['customer-due', orgId, phone],
      enabled: open && online,
      queryFn: () => fetchCustomerDue(db, orgId, phone),
    })),
  });
  const serverBalance = new Map<string, number>();
  balances.forEach((q, i) => {
    const phone = phones[i];
    if (phone && q.data) serverBalance.set(phone, q.data.balancePaise);
  });
  const left = duesLeft(dueRows, paidBack, serverBalance);
  const stillDue = (bill: StoredBill) => (bill.void ? 0 : (left.get(bill.id) ?? 0));
  const dueBills = bills.filter((b) => stillDue(b) > 0);
  const shown = onlyDue && dueBills.length > 0 ? dueBills : bills;
  const today = bills.filter((b) => b.payload.businessDate === bills[0]?.payload.businessDate);
  const total = today.filter((b) => !b.void).reduce((s, b) => s + b.payload.totals.totalPaise, 0);

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) {
          setSelected(undefined);
          setOnlyDue(false);
          onClose();
        }
      }}
    >
      <SheetContent
        side="right"
        title={selected ? selected.payload.billNumber : 'Bills on this device'}
        {...(selected
          ? {}
          : { description: `${today.length} today · ${formatINR(total)} (excluding voids)` })}
        className="!max-w-lg"
      >
        {selected ? (
          <div className="flex flex-col gap-4">
            <Button
              variant="ghost"
              className="-ml-2 self-start"
              onClick={() => {
                setSelected(undefined);
              }}
            >
              <Icon icon={ArrowLeft} size={18} />
              All bills
            </Button>
            <div className="flex flex-wrap items-center gap-2">
              <Status bill={selected} />
              {selected.error ? <p className="text-sm text-danger">{selected.error}</p> : null}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                size="lg"
                onClick={() => {
                  const width = savedPaperWidth();
                  print(
                    <Receipt
                      bill={{ ...selected.payload, payments: effectivePayments(selected) }}
                      context={context}
                      width={width}
                      {...(selected.void ? { voided: selected.void } : {})}
                    />,
                    width,
                  );
                }}
              >
                <Icon icon={Printer} size={18} />
                Reprint
              </Button>
              <Button size="lg" asChild>
                <a href={whatsAppLink(selected.payload, context)} target="_blank" rel="noreferrer">
                  <Icon icon={MessageCircle} size={18} />
                  WhatsApp
                </a>
              </Button>
            </div>
            {!selected.void ? (
              <div className="grid gap-2 sm:grid-cols-2">
                {selected.payload.payments.some(
                  (p) => p.mode === 'advance' || p.mode === 'online',
                ) ? null : (
                  <>
                    {onClearDue && selected.payload.customerPhone && stillDue(selected) > 0 ? (
                      <Button
                        variant="accent"
                        size="lg"
                        onClick={() => {
                          onClearDue(selected.payload.customerPhone ?? '', stillDue(selected));
                          // Bills opens on the list next time, not on this bill.
                          setSelected(undefined);
                        }}
                      >
                        Clear due
                      </Button>
                    ) : null}
                    <Button
                      size="lg"
                      onClick={() => {
                        setToDue(false);
                        setChanging(selected);
                      }}
                    >
                      Change payment
                    </Button>
                    {effectivePayments(selected).every((p) => p.mode === 'due') ? null : (
                      <Button
                        size="lg"
                        onClick={() => {
                          setToDue(true);
                          setChanging(selected);
                        }}
                      >
                        Put on due
                      </Button>
                    )}
                  </>
                )}
                <Button
                  variant="danger"
                  size="lg"
                  onClick={() => {
                    setVoiding(selected);
                  }}
                >
                  Void or edit items
                </Button>
              </div>
            ) : (
              <p className="text-sm text-ink-2">
                Voided by {selected.void.approvedByName}: {selected.void.reason}
              </p>
            )}
            <div className="overflow-x-auto rounded-md border border-line bg-sunken p-3">
              <Receipt
                bill={{ ...selected.payload, payments: effectivePayments(selected) }}
                context={context}
                width={80}
                {...(selected.void ? { voided: selected.void } : {})}
              />
            </div>
          </div>
        ) : (
          <>
            <SyncProblems
              device={device}
              outlet={context.outlet}
              syncKey={syncKey}
              onChanged={onChanged}
            />
            {bills.length === 0 ? (
              <p className="py-8 text-ink-2">No bills on this device yet.</p>
            ) : null}
            {dueBills.length > 0 ? (
              <Segmented
                label="Show"
                value={onlyDue ? 'due' : 'all'}
                options={[
                  { value: 'all', label: 'All bills' },
                  { value: 'due', label: `On due (${String(dueBills.length)})` },
                ]}
                onChange={(v) => {
                  setOnlyDue(v === 'due');
                }}
              />
            ) : null}
            <ul>
              {shown.map((bill) => {
                const due = stillDue(bill);
                const cleared = !bill.void && due === 0 && dueOn(bill) > 0;
                return (
                  <li
                    key={bill.id}
                    className="flex items-center gap-2 border-b border-line last:border-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(bill);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left active:bg-sunken"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="flex items-baseline gap-2">
                          <span className="num font-semibold">{bill.payload.billNumber}</span>
                          <span className="text-sm text-ink-2">
                            {time.format(new Date(bill.createdAt))}
                          </span>
                        </p>
                        <p className="truncate text-sm text-ink-2">
                          {bill.payload.channel ? `${channelLabel(bill.payload) ?? ''} · ` : ''}
                          {bill.payload.lines.map((l) => `${l.qty} × ${l.name}`).join(', ')}
                        </p>
                        <div className="mt-1">
                          <Status bill={bill} />
                        </div>
                      </div>
                      <span className="flex flex-col items-end">
                        <span
                          className={bill.void ? 'num text-ink-3 line-through' : 'num font-medium'}
                        >
                          {formatINR(bill.payload.totals.totalPaise)}
                        </span>
                        {bill.void ? null : (
                          <span
                            className={
                              due > 0 ? 'text-sm font-medium text-danger' : 'text-sm text-ink-2'
                            }
                          >
                            {cleared ? 'Due cleared' : paidBy(bill)}
                          </span>
                        )}
                      </span>
                    </button>
                    {onClearDue && due > 0 && bill.payload.customerPhone ? (
                      <Button
                        variant="accent"
                        onClick={() => {
                          onClearDue(bill.payload.customerPhone ?? '', due);
                          setOnlyDue(false);
                        }}
                      >
                        Clear due
                      </Button>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </>
        )}
        {portal}
      </SheetContent>

      <VoidDialog
        bill={voiding}
        approvers={approvers}
        {...(self ? { self } : {})}
        onClose={() => {
          setVoiding(undefined);
        }}
        canRebill={onRebill !== undefined}
        onVoid={({ rebill, ...v }) => {
          const bill = voiding;
          setVoiding(undefined);
          if (!bill) return;
          void outbox
            .requestVoid(bill.id, { ...v, at: new Date().toISOString() })
            .then(async () => {
              toast({
                title: rebill ? 'Bill voided: bill it again' : 'Bill voided',
                description: `${bill.payload.billNumber} · ${v.reason}`,
                tone: 'success',
              });
              await load();
              onChanged();
              if (rebill && onRebill) {
                setSelected(undefined);
                onRebill(bill.payload);
              }
            });
        }}
      />
      <ChangePaymentDialog
        bill={changing}
        approvers={approvers}
        {...(self ? { self } : {})}
        {...(toDue ? { initialMode: 'due' as const } : {})}
        onClose={() => {
          setChanging(undefined);
        }}
        onChange={(change) => {
          const bill = changing;
          setChanging(undefined);
          if (!bill) return;
          void outbox
            .changePayments(bill.id, { ...change, at: new Date().toISOString() })
            .then(async () => {
              toast({
                title: change.payments.every((p) => p.mode === 'due')
                  ? 'Put on due'
                  : 'Payment changed',
                description: bill.payload.billNumber,
                tone: 'success',
              });
              await load();
              onChanged();
            });
        }}
      />
    </Sheet>
  );
}
