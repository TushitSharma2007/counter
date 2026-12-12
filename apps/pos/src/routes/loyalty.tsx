import { brand } from '@repo/config/brand';
import {
  addStampPoint,
  fetchLoyaltySetup,
  fetchMenu,
  getMe,
  listManagedOutlets,
  saveLoyaltyProgram,
  setOutletStamps,
  setStampPointActive,
  type LoyaltySetup,
  type StampMode,
  type StampPoint,
} from '@repo/db';
import { TEMPLATES, type ProgramInput } from '@repo/loyalty-core';
import { Button, Icon, Input, Segmented, Select, StatusPill, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { createFileRoute, Link, redirect } from '@tanstack/react-router';
import { ArrowLeft, ExternalLink, Nfc, Plus } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { loadDevice } from '../lib/device.ts';
import { requireBackOffice } from '../lib/subscription.ts';
import { RewardsLog } from '../loyalty/RewardsLog.tsx';
import { TagDialog } from '../loyalty/TagDialog.tsx';

// Imprint inside Counter: the owner sets up the card (how many stamps, what reward, how stamps
// are approved) and its NFC stamps, each written from a phone with NFC Tools.
export const Route = createFileRoute('/loyalty')({
  beforeLoad: async () => {
    if (loadDevice()) throw redirect({ to: '/' });
    const { data } = await db.auth.getSession();
    if (!data.session) throw redirect({ to: '/login' });
    await requireBackOffice();
  },
  component: LoyaltyPage,
});

const MODES: { value: StampMode; label: string }[] = [
  { value: 'bill_match', label: 'Their number on a bill' },
  { value: 'staff_approval', label: 'The counter approves' },
];

interface Draft {
  cardName: string;
  stamps: string;
  /** The free item, from the menu (its recipe comes out of stock when given). */
  rewardItemId: string;
  validDays: string;
  mode: StampMode;
  minutes: string;
}

interface MenuPick {
  id: string;
  name: string;
}

function draftFrom(setup: LoyaltySetup, items: MenuPick[]): Draft {
  const tier = setup.program?.tiers.at(-1);
  const reward = tier?.reward;
  const named = reward && (reward.kind === 'free_item' || reward.kind === 'bogo') ? reward : null;
  // Cards set up before the reward was a menu item: find it by name.
  const itemId =
    named?.itemId ??
    items.find((i) => i.name.toLowerCase() === (named?.name ?? 'cold coffee').toLowerCase())?.id;
  return {
    cardName: setup.program?.design.cardName ?? 'Coffee card',
    stamps: String(tier?.at ?? 9),
    rewardItemId: itemId ?? '',
    validDays: String(tier?.validDays ?? 30),
    mode: setup.stampMode,
    minutes: String(setup.billMatchMinutes),
  };
}

function LoyaltyPage() {
  const client = useQueryClient();
  const me = useQuery({ queryKey: ['me'], queryFn: () => getMe(db) });
  const outlets = useQuery({
    queryKey: ['managed-outlets'],
    queryFn: () => listManagedOutlets(db),
  });
  const orgId = outlets.data?.[0]?.orgId;
  const setup = useQuery({
    queryKey: ['loyalty-setup', orgId],
    enabled: orgId !== undefined,
    queryFn: () => fetchLoyaltySetup(db, orgId ?? ''),
  });
  const isOwner = me.data?.role === 'owner';
  const [writing, setWriting] = useState<StampPoint>();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['loyalty-setup'] });
    void client.invalidateQueries({ queryKey: ['loyalty-on'] });
  };
  const outletName = (id: string) => outlets.data?.find((o) => o.id === id)?.name ?? '';
  const slug = setup.data?.slug;
  const menu = useQuery({
    queryKey: ['loyalty-menu', orgId],
    enabled: orgId !== undefined,
    queryFn: () => fetchMenu(db, { orgId: orgId ?? '' }),
  });
  const items: MenuPick[] = (menu.data?.items ?? [])
    .map((i) => ({ id: i.id, name: i.name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="flex h-16 shrink-0 items-center gap-2 bg-ink px-2 text-canvas md:px-4">
        <Link
          to="/home"
          aria-label="My outlets"
          className="flex h-11 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm font-medium active:bg-canvas/10"
        >
          <Icon icon={ArrowLeft} size={18} />
          <span className="hidden sm:inline">My outlets</span>
        </Link>
        <span className="truncate font-display text-lg font-semibold sm:ml-2">Loyalty card</span>
        {slug && setup.data?.program ? (
          <a
            href={`${brand.stampLinkOrigin}/c/${slug}`}
            target="_blank"
            rel="noreferrer"
            className="ml-auto flex h-11 shrink-0 items-center gap-1.5 rounded-md px-3 text-sm font-medium active:bg-canvas/10"
          >
            <Icon icon={ExternalLink} size={18} />
            Customer’s view
          </a>
        ) : null}
      </header>

      <main className="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-6">
        {setup.data && orgId && menu.data ? (
          <>
            <ProgramForm
              key={JSON.stringify(setup.data.program ?? null) + setup.data.stampMode}
              orgId={orgId}
              setup={setup.data}
              items={items}
              canEdit={isOwner}
              onSaved={refresh}
            />
            {setup.data.program ? <RewardsLog orgId={orgId} /> : null}
            {setup.data.program ? (
              <OutletStamps
                key={JSON.stringify(setup.data.outletStamps)}
                outlets={outlets.data ?? []}
                own={setup.data.outletStamps}
                cardStamps={setup.data.program.tiers.at(-1)?.at ?? 9}
                onChanged={refresh}
              />
            ) : null}
            {setup.data.program ? (
              <Stamps
                points={setup.data.points}
                outlets={outlets.data ?? []}
                outletName={outletName}
                onWrite={setWriting}
                onChanged={refresh}
              />
            ) : null}
          </>
        ) : (
          <p className="text-ink-2">
            {setup.isError ? 'Couldn’t load the loyalty card.' : 'Loading…'}
          </p>
        )}
      </main>
      <TagDialog
        point={writing}
        onClose={() => {
          setWriting(undefined);
        }}
      />
    </div>
  );
}

function ProgramForm({
  orgId,
  setup,
  items,
  canEdit,
  onSaved,
}: {
  orgId: string;
  setup: LoyaltySetup;
  items: MenuPick[];
  canEdit: boolean;
  onSaved: () => void;
}) {
  const [d, setD] = useState<Draft>(() => draftFrom(setup, items));
  const rewardItem = items.find((i) => i.id === d.rewardItemId);
  const [busy, setBusy] = useState(false);
  const stamps = Number(d.stamps);
  const minutes = Number(d.minutes);
  const valid =
    Number.isInteger(minutes) &&
    minutes >= 1 &&
    minutes <= 120 &&
    d.cardName.trim() !== '' &&
    Number.isInteger(stamps) &&
    stamps >= 3 &&
    stamps <= 20 &&
    rewardItem !== undefined &&
    Number(d.validDays) >= 1;

  const save = async () => {
    if (!rewardItem) return;
    setBusy(true);
    try {
      const base = setup.program ?? TEMPLATES.classic;
      const program: ProgramInput = {
        ...base,
        type: 'stamps',
        tiers: [
          {
            at: stamps,
            reward: { kind: 'free_item', name: rewardItem.name, itemId: rewardItem.id },
            validDays: Number(d.validDays),
            resetsCard: true,
          },
        ],
        design: { ...(base.design ?? {}), cardName: d.cardName.trim() },
      };
      await saveLoyaltyProgram(db, {
        orgId,
        program,
        stampMode: d.mode,
        billMatchMinutes: minutes,
      });
      toast({
        title: setup.program ? 'Loyalty card saved' : 'Loyalty card is on',
        tone: 'success',
      });
      onSaved();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Couldn’t save.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="card" className="flex flex-col gap-4">
      <div>
        <h1 id="card" className="font-display text-2xl font-semibold">
          {setup.program ? 'The card' : 'Start a loyalty card'}
        </h1>
        <p className="text-ink-2">
          Customers tap the stamp at the counter and collect stamps on their phone. No app.
        </p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input
          label="Card name"
          value={d.cardName}
          maxLength={30}
          disabled={!canEdit}
          onChange={(e) => {
            setD({ ...d, cardName: e.target.value });
          }}
        />
        <Input
          label="Stamps for a reward"
          inputMode="numeric"
          value={d.stamps}
          disabled={!canEdit}
          hint="3 to 20"
          onChange={(e) => {
            setD({ ...d, stamps: e.target.value.replace(/\D/g, '') });
          }}
        />
        <Select
          label="Reward: a free…"
          value={d.rewardItemId}
          disabled={!canEdit}
          options={[
            ...(d.rewardItemId ? [] : [{ value: '', label: 'Pick from the menu' }]),
            ...items.map((i) => ({ value: i.id, label: i.name })),
          ]}
          onChange={(e) => {
            setD({ ...d, rewardItemId: e.target.value });
          }}
        />
        <Input
          label="Reward lasts (days)"
          inputMode="numeric"
          value={d.validDays}
          disabled={!canEdit}
          onChange={(e) => {
            setD({ ...d, validDays: e.target.value.replace(/\D/g, '') });
          }}
        />
      </div>
      <Segmented
        label="A stamp counts when"
        value={d.mode}
        options={MODES}
        onChange={(mode) => {
          if (canEdit) setD({ ...d, mode });
        }}
      />
      {d.mode === 'bill_match' ? (
        <Input
          label="Bill within the last (minutes)"
          inputMode="numeric"
          className="max-w-64"
          value={d.minutes}
          disabled={!canEdit}
          hint="1 to 120"
          onChange={(e) => {
            setD({ ...d, minutes: e.target.value.replace(/\D/g, '') });
          }}
        />
      ) : null}
      <p className="text-sm text-ink-2">
        {d.mode === 'bill_match'
          ? `If the customer’s number is on a bill at that outlet in the last ${d.minutes || '…'} minutes, the stamp is given at once. If not, no stamp. One bill gives one stamp.`
          : 'Every stamp waits for the counter to approve it, under Stamps on the billing screen.'}
      </p>
      {canEdit ? (
        <Button
          variant="accent"
          size="lg"
          className="self-start"
          busy={busy}
          disabled={!valid}
          onClick={() => void save()}
        >
          {setup.program ? 'Save' : 'Start the card'}
        </Button>
      ) : (
        <p className="text-sm text-ink-2">Only the owner changes the card.</p>
      )}
    </section>
  );
}

/** Each outlet runs its own card and may set its own number of stamps for the reward. */
function OutletStamps({
  outlets,
  own,
  cardStamps,
  onChanged,
}: {
  outlets: { id: string; name: string }[];
  own: Record<string, number>;
  cardStamps: number;
  onChanged: () => void;
}) {
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(outlets.map((o) => [o.id, own[o.id] ? String(own[o.id]) : ''])),
  );
  const [busy, setBusy] = useState('');

  const save = async (outletId: string) => {
    const text = typed[outletId] ?? '';
    const n = text === '' ? null : Number(text);
    if (n !== null && (n < 3 || n > 20)) {
      toast({ title: 'Use 3 to 20 stamps.', tone: 'danger' });
      return;
    }
    setBusy(outletId);
    try {
      await setOutletStamps(db, outletId, n);
      toast({ title: 'Saved', tone: 'success' });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Couldn’t save.', tone: 'danger' });
    } finally {
      setBusy('');
    }
  };

  return (
    <section aria-labelledby="outlet-stamps" className="flex flex-col gap-4">
      <div>
        <h2 id="outlet-stamps" className="text-xl font-semibold">
          Stamps at each outlet
        </h2>
        <p className="text-ink-2">
          Each outlet has its own card. Leave it empty to use the card’s{' '}
          <span className="num">{cardStamps}</span>.
        </p>
      </div>
      <ul className="flex flex-col">
        {outlets.map((o) => {
          const text = typed[o.id] ?? '';
          const saved = own[o.id] ? String(own[o.id]) : '';
          return (
            <li key={o.id} className="flex flex-wrap items-end gap-3 border-b border-line py-3">
              <p className="min-w-32 flex-1 pb-3 font-medium">{o.name}</p>
              <Input
                label="Stamps for a reward"
                inputMode="numeric"
                className="w-40"
                placeholder={String(cardStamps)}
                value={text}
                onChange={(e) => {
                  setTyped({ ...typed, [o.id]: e.target.value.replace(/\D/g, '').slice(0, 2) });
                }}
              />
              <Button
                size="lg"
                variant="secondary"
                busy={busy === o.id}
                disabled={text === saved}
                onClick={() => void save(o.id)}
              >
                Save
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Stamps({
  points,
  outlets,
  outletName,
  onWrite,
  onChanged,
}: {
  points: StampPoint[];
  outlets: { id: string; name: string }[];
  outletName: (id: string) => string;
  onWrite: (p: StampPoint) => void;
  onChanged: () => void;
}) {
  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [label, setLabel] = useState('Counter stamp');
  const [busy, setBusy] = useState(false);
  const nfc = points.filter((p) => p.kind === 'nfc_basic');

  const add = async () => {
    setBusy(true);
    try {
      await addStampPoint(db, {
        outletId: outletId || (outlets[0]?.id ?? ''),
        kind: 'nfc_basic',
        label,
      });
      toast({ title: 'Stamp added. Now write its tag.', tone: 'success' });
      onChanged();
    } catch (e) {
      toast({ title: e instanceof Error ? e.message : 'Couldn’t add it.', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-labelledby="stamps" className="flex flex-col gap-4">
      <div>
        <h2 id="stamps" className="text-xl font-semibold">
          NFC stamps
        </h2>
        <p className="text-ink-2">
          A tag inside the stamp at the counter. Write each one from a phone with NFC Tools.
        </p>
      </div>
      {nfc.length === 0 ? (
        <p className="text-ink-2">No stamps yet. Add one for each counter.</p>
      ) : (
        <ul className="flex flex-col">
          {nfc.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-3 border-b border-line py-3">
              <Icon icon={Nfc} size={20} className="text-ink-2" />
              <div className="min-w-0 flex-1">
                <p className="font-medium">{p.label}</p>
                <p className="text-sm text-ink-2">
                  {outletName(p.outletId)}
                  {p.lastCounter === null
                    ? ''
                    : p.lastCounter === 1
                      ? ' · tapped once'
                      : ` · tapped ${String(p.lastCounter)} times`}
                </p>
              </div>
              {!p.isActive ? (
                <StatusPill tone="neutral">Off</StatusPill>
              ) : p.tagUid ? (
                <StatusPill tone="success">Working</StatusPill>
              ) : (
                <StatusPill tone="warning">Not tapped yet</StatusPill>
              )}
              <Button
                size="lg"
                variant="secondary"
                onClick={() => {
                  onWrite(p);
                }}
              >
                Write tag
              </Button>
              <Button
                size="lg"
                variant="ghost"
                onClick={() => {
                  void setStampPointActive(db, p.id, !p.isActive).then(onChanged, (e: unknown) => {
                    toast({
                      title: e instanceof Error ? e.message : 'Couldn’t change it.',
                      tone: 'danger',
                    });
                  });
                }}
              >
                {p.isActive ? 'Switch off' : 'Switch on'}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-end gap-3">
        {outlets.length > 1 ? (
          <Select
            label="Outlet"
            value={outletId}
            options={outlets.map((o) => ({ value: o.id, label: o.name }))}
            onChange={(e) => {
              setOutletId(e.target.value);
            }}
          />
        ) : null}
        <Input
          label="Stamp name"
          value={label}
          maxLength={40}
          onChange={(e) => {
            setLabel(e.target.value);
          }}
        />
        <Button size="lg" busy={busy} disabled={label.trim() === ''} onClick={() => void add()}>
          <Icon icon={Plus} size={18} />
          Add NFC stamp
        </Button>
      </div>
    </section>
  );
}
