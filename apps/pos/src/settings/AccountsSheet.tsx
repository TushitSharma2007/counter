// Monthly accounts for the CA: the few figures Counter can't know, typed in by the owner for an
// outlet and a month, and the outlet's fixed assets. Counter's own numbers (sales, stock,
// expenses, drawer cash) go straight to the Accounts workbook in Google Sheets.
import {
  addFixedAsset,
  fetchAccountEntry,
  fetchOutletSheets,
  listFixedAssets,
  markAssetGone,
  saveAccountEntry,
  type AccountEntry,
  type EntryField,
  type EntryState,
  type ManagedOutlet,
} from '@repo/db';
import {
  Button,
  formatINR,
  Icon,
  Input,
  parseRupees,
  rupeesText,
  Select,
  Sheet,
  SheetContent,
  Textarea,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const monthLabel = (m: string) => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? ''} ${m.slice(0, 4)}`;
const dayLabel = (d: string) => `${String(Number(d.slice(8, 10)))} ${monthLabel(d)}`;

/** This month and the 11 before it, newest first, as "2026-12-01". */
function recentMonths(today: string): string[] {
  const out: string[] = [];
  let y = Number(today.slice(0, 4));
  let m = Number(today.slice(5, 7));
  for (let i = 0; i < 12; i += 1) {
    out.push(`${String(y)}-${String(m).padStart(2, '0')}-01`);
    m -= 1;
    if (m === 0) {
      m = 12;
      y -= 1;
    }
  }
  return out;
}

const FIELDS: { key: EntryField; label: string; hint: string; negative?: boolean }[] = [
  {
    key: 'bankPaise',
    label: 'Bank balance at month end',
    hint: 'From the bank statement',
    negative: true,
  },
  { key: 'supplierDuesPaise', label: 'Suppliers not paid yet', hint: 'Bills still to pay' },
  { key: 'loansPaise', label: 'Loans still to repay', hint: 'What is left of any loan' },
  { key: 'otherAssetsPaise', label: 'Other assets', hint: 'Deposits paid, money lent' },
  { key: 'otherLiabilitiesPaise', label: 'Other money owed', hint: 'Rent or salary due' },
  {
    key: 'capitalPaise',
    label: 'Capital put in (total so far)',
    hint: 'Ask your CA if it is capital or a loan',
    negative: true,
  },
  {
    key: 'drawingsPaise',
    label: 'Other drawings this month',
    hint: 'Money or goods taken, not from a drawer',
  },
];

export function AccountsSheet({
  open,
  outlets,
  today,
  onClose,
}: {
  open: boolean;
  outlets: ManagedOutlet[];
  /** Today's business day, "2026-12-14". */
  today: string;
  onClose: () => void;
}) {
  const [outletId, setOutletId] = useState('');
  const outlet = outlets.find((o) => o.id === outletId) ?? outlets[0];
  const months = recentMonths(today);
  const [month, setMonth] = useState(months[0] ?? '');
  const entry = useQuery({
    queryKey: ['account-entry', outlet?.id, month],
    enabled: open && outlet !== undefined,
    queryFn: () => fetchAccountEntry(db, outlet?.orgId ?? '', outlet?.id ?? '', month),
  });
  const sheets = useQuery({
    queryKey: ['outlet-sheets', outlet?.orgId],
    enabled: open && outlet !== undefined,
    queryFn: () => fetchOutletSheets(db, outlet?.orgId ?? ''),
  });
  const workbook = sheets.data?.outlets.find((o) => o.outletId === outlet?.id)?.accountsUrl;

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Accounts for the CA"
        description="Counter fills in sales, stock, expenses and drawer cash. Type in what it can't know, once a month."
      >
        <div className="flex flex-col gap-6">
          <div className="grid grid-cols-2 gap-3">
            {outlets.length > 1 ? (
              <Select
                label="Outlet"
                value={outlet?.id ?? ''}
                options={outlets.map((o) => ({ value: o.id, label: o.name }))}
                onChange={(e) => {
                  setOutletId(e.target.value);
                }}
              />
            ) : null}
            <Select
              label="Month"
              value={month}
              options={months.map((m) => ({ value: m, label: monthLabel(m) }))}
              onChange={(e) => {
                setMonth(e.target.value);
              }}
            />
          </div>
          {workbook ? (
            <a
              href={workbook}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-12 items-center gap-2 self-start font-semibold underline underline-offset-4"
            >
              Open the accounts workbook
              <Icon icon={ExternalLink} size={16} />
            </a>
          ) : (
            <p className="text-sm text-ink-2">
              The accounts workbook appears in your Google Sheets folder within the hour.
            </p>
          )}
          {entry.isPending ? <p className="text-ink-2">Loading…</p> : null}
          {entry.isError ? (
            <p className="text-danger">Couldn&rsquo;t load. Check your connection.</p>
          ) : null}
          {entry.data && outlet ? (
            <EntryForm key={`${outlet.id}-${month}`} state={entry.data} month={month} />
          ) : null}
          {outlet ? <FixedAssets orgId={outlet.orgId} outletId={outlet.id} today={today} /> : null}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function EntryForm({ state, month }: { state: EntryState; month: string }) {
  const queryClient = useQueryClient();
  const [text, setText] = useState<Record<EntryField, string>>(() => {
    const out = {} as Record<EntryField, string>;
    for (const f of FIELDS) {
      const v = state.entry[f.key];
      out[f.key] = v === null ? '' : rupeesText(v);
    }
    return out;
  });
  const [note, setNote] = useState(state.entry.note ?? '');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const next: AccountEntry = { ...state.entry, note: note.trim() || null };
    for (const f of FIELDS) {
      const raw = text[f.key].trim();
      if (raw === '') {
        next[f.key] = null;
        continue;
      }
      const minus = f.negative && raw.startsWith('-');
      const paise = parseRupees(minus ? raw.slice(1) : raw);
      if (paise === undefined) {
        setError(`Check “${f.label}”.`);
        return;
      }
      next[f.key] = minus ? -paise : paise;
    }
    setBusy(true);
    setError(undefined);
    try {
      await saveAccountEntry(db, next);
      toast({ title: 'Accounts saved', description: monthLabel(month), tone: 'success' });
      await queryClient.invalidateQueries({ queryKey: ['account-entry'] });
    } catch {
      setError('Couldn’t save. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label={`Figures for ${monthLabel(month)}`} className="flex flex-col gap-4">
      <h3 className="font-semibold">{monthLabel(month)}</h3>
      {FIELDS.map((f) => {
        const carried = state.carried[f.key];
        return (
          <Input
            key={f.key}
            label={f.label}
            inputMode="decimal"
            value={text[f.key]}
            placeholder={carried ? rupeesText(carried.paise) : ''}
            hint={
              carried && text[f.key] === ''
                ? `Blank keeps ${formatINR(carried.paise)} from ${monthLabel(carried.month)}`
                : f.hint
            }
            onChange={(e) => {
              setText({ ...text, [f.key]: e.target.value });
            }}
          />
        );
      })}
      <Textarea
        label="Note for the CA (optional)"
        rows={2}
        value={note}
        maxLength={500}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button variant="accent" size="lg" busy={busy} onClick={() => void save()}>
        Save {monthLabel(month)}
      </Button>
    </section>
  );
}

function FixedAssets({
  orgId,
  outletId,
  today,
}: {
  orgId: string;
  outletId: string;
  today: string;
}) {
  const queryClient = useQueryClient();
  const assets = useQuery({
    queryKey: ['fixed-assets', outletId],
    queryFn: () => listFixedAssets(db, outletId),
  });
  const [name, setName] = useState('');
  const [boughtOn, setBoughtOn] = useState(today);
  const [cost, setCost] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['fixed-assets', outletId] });

  const add = async () => {
    const paise = parseRupees(cost);
    if (!name.trim() || paise === undefined || paise <= 0 || !boughtOn) {
      setError('Give it a name, the day it was bought and what it cost.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await addFixedAsset(db, { orgId, outletId, name, boughtOn, costPaise: paise });
      setName('');
      setCost('');
      await refresh();
    } catch {
      setError('Couldn’t add it. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Fixed assets" className="flex flex-col gap-3 border-t border-line pt-5">
      <h3 className="font-semibold">Fixed assets</h3>
      <p className="text-sm text-ink-2">
        Machines, furniture and fittings, at what they cost. Your CA works out depreciation.
      </p>
      {assets.data && assets.data.length > 0 ? (
        <ul className="rounded-lg border border-line bg-surface">
          {assets.data.map((a) => (
            <li
              key={a.id}
              className="flex items-center gap-3 border-b border-line py-2 pr-1 pl-3 last:border-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{a.name}</p>
                <p className="num text-sm text-ink-2">
                  {formatINR(a.costPaise)} · bought {dayLabel(a.boughtOn)}
                  {a.soldOn ? ` · gone ${dayLabel(a.soldOn)}` : ''}
                </p>
              </div>
              <Button
                variant="ghost"
                onClick={() => {
                  void markAssetGone(db, a.id, a.soldOn ? null : today).then(refresh);
                }}
              >
                {a.soldOn ? 'Still here' : 'Sold or gone'}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid grid-cols-2 gap-3">
        <Input
          label="Asset"
          placeholder="Espresso machine"
          className="col-span-2"
          value={name}
          maxLength={120}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
        <Input
          label="Bought on"
          type="date"
          value={boughtOn}
          onChange={(e) => {
            setBoughtOn(e.target.value);
          }}
        />
        <Input
          label="Cost"
          inputMode="decimal"
          placeholder="150000"
          value={cost}
          onChange={(e) => {
            setCost(e.target.value);
          }}
        />
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button busy={busy} onClick={() => void add()}>
        Add asset
      </Button>
    </section>
  );
}
