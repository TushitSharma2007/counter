import {
  fetchLoyaltySetup,
  fetchMenu,
  saveLoyaltyProgram,
  setOutletStamps,
  type LoyaltySetup,
  type StampMode,
  type StampPoint,
} from '@repo/db';
import { TEMPLATES, type ProgramInput } from '@repo/loyalty-core';
import { Button, Input, Segmented, Select, toast } from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { failure, useDb } from './context.tsx';
import { PairDialog } from './PairDialog.tsx';
import { RewardsLog } from './RewardsLog.tsx';
import { StampPoints } from './StampPoints.tsx';
import { TagDialog } from './TagDialog.tsx';

// The owner sets up the card (how many stamps, what reward, how stamps are approved), each
// outlet's stamps for the reward, and the stamps at the counter: NFC tags and QR screens.
// Shown in Counter (Loyalty card) and in the Imprint merchant console.

export interface ConsoleOutlet {
  id: string;
  name: string;
}

const MODES: { value: StampMode; label: string }[] = [
  { value: 'bill_match', label: 'Their number on a bill' },
  { value: 'staff_approval', label: 'The counter approves' },
];

interface Draft {
  cardName: string;
  stamps: string;
  /** The free item, from the menu (its recipe comes out of stock when given). */
  rewardItemId: string;
  /** Cafés with no menu here (Imprint on its own): the free item's name. */
  rewardName: string;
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
    rewardName: named?.name ?? '',
    validDays: String(tier?.validDays ?? 30),
    mode: setup.stampMode,
    minutes: String(setup.billMatchMinutes),
  };
}

/** Everything the owner sets up, in one column. */
export function LoyaltySettings({
  orgId,
  outlets,
  isOwner,
  withRewards = true,
}: {
  orgId: string;
  outlets: ConsoleOutlet[];
  isOwner: boolean;
  /** The rewards list (the console shows it on its own page). */
  withRewards?: boolean;
}) {
  const db = useDb();
  const client = useQueryClient();
  const setup = useQuery({
    queryKey: ['loyalty-setup', orgId],
    queryFn: () => fetchLoyaltySetup(db, orgId),
    // A QR screen waiting for its device: notice when it is paired.
    refetchInterval: (q) =>
      q.state.data?.points.some((p) => p.kind === 'qr_rotating' && p.isActive && !p.displayPairedAt)
        ? 4_000
        : false,
  });
  const menu = useQuery({
    queryKey: ['loyalty-menu', orgId],
    queryFn: () => fetchMenu(db, { orgId }),
  });
  const [writing, setWriting] = useState<StampPoint>();
  const [pairing, setPairing] = useState<StampPoint>();
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['loyalty-setup'] });
    void client.invalidateQueries({ queryKey: ['loyalty-on'] });
  };
  const items: MenuPick[] = (menu.data?.items ?? [])
    .map((i) => ({ id: i.id, name: i.name }))
    .sort((a, b) => a.name.localeCompare(b.name));

  if (!setup.data || !menu.data) {
    return (
      <p className="text-ink-2">
        {setup.isError || menu.isError ? 'Couldn’t load the loyalty card.' : 'Loading…'}
      </p>
    );
  }
  const program = setup.data.program;
  return (
    <>
      <ProgramForm
        key={JSON.stringify(program ?? null) + setup.data.stampMode}
        orgId={orgId}
        setup={setup.data}
        items={items}
        canEdit={isOwner}
        onSaved={refresh}
      />
      {program && withRewards ? <RewardsLog orgId={orgId} /> : null}
      {program ? (
        <OutletStamps
          key={JSON.stringify(setup.data.outletStamps)}
          outlets={outlets}
          own={setup.data.outletStamps}
          cardStamps={program.tiers.at(-1)?.at ?? 9}
          onChanged={refresh}
        />
      ) : null}
      {program ? (
        <StampPoints
          points={setup.data.points}
          outlets={outlets}
          onWrite={setWriting}
          onPair={setPairing}
          onChanged={refresh}
        />
      ) : null}
      <TagDialog
        point={writing}
        onClose={() => {
          setWriting(undefined);
        }}
      />
      <PairDialog
        point={pairing}
        onClose={() => {
          setPairing(undefined);
          refresh();
        }}
      />
    </>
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
  const db = useDb();
  const [d, setD] = useState<Draft>(() => draftFrom(setup, items));
  const fromMenu = items.length > 0;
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
    (fromMenu ? rewardItem !== undefined : d.rewardName.trim() !== '') &&
    Number(d.validDays) >= 1;

  const save = async () => {
    setBusy(true);
    try {
      const base = setup.program ?? TEMPLATES.classic;
      const reward = rewardItem
        ? { kind: 'free_item' as const, name: rewardItem.name, itemId: rewardItem.id }
        : { kind: 'free_item' as const, name: d.rewardName.trim() };
      const program: ProgramInput = {
        ...base,
        type: 'stamps',
        tiers: [{ at: stamps, reward, validDays: Number(d.validDays), resetsCard: true }],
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
      toast({ title: failure(e, 'Couldn’t save.'), tone: 'danger' });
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
          Customers tap the stamp or scan the QR at the counter and collect stamps on their phone.
          No app.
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
        {fromMenu ? (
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
        ) : (
          <Input
            label="Reward: a free…"
            value={d.rewardName}
            maxLength={60}
            placeholder="Cold Coffee"
            disabled={!canEdit}
            onChange={(e) => {
              setD({ ...d, rewardName: e.target.value });
            }}
          />
        )}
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
          ? `If the customer’s number is on a bill at that outlet in the last ${d.minutes || '…'} minutes, the stamp is given at once. If not, no stamp. One bill gives one stamp. This needs bills made in Counter.`
          : 'Every stamp waits for the counter to approve it, under Stamps waiting.'}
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
  outlets: ConsoleOutlet[];
  own: Record<string, number>;
  cardStamps: number;
  onChanged: () => void;
}) {
  const db = useDb();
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
      toast({ title: failure(e, 'Couldn’t save.'), tone: 'danger' });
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
