import { countCups, wasteCups, type CupKind, type DeviceAuth, type OutletCups } from '@repo/db';
import { uuidv7 } from '@repo/pos-core';
import { Button, cx, Input, Segmented, Sheet, SheetContent, toast } from '@repo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { outletCupsKey, useOutletCups } from './cups.ts';

type Mode = CupKind | 'wasted';
type Cup = OutletCups['cups'][number];

const REASONS = ['Damaged', 'Used for something else', 'Fell or spilt'];

/** How a count came out: short, extra or right. */
function verdict(counted: number, expected: number): { text: string; tone: string } {
  const diff = counted - Math.round(expected);
  if (diff === 0) return { text: 'Matches', tone: 'text-success' };
  return diff < 0
    ? { text: `${-diff} short`, tone: 'text-danger' }
    : { text: `${diff} extra`, tone: 'text-warning' };
}

/**
 * Cups at the counter: count every size at opening and at closing (without seeing what Counter
 * expects, so the count is honest), then see how it compares; and mark cups thrown away.
 */
export function CupsSheet({
  open,
  outletId,
  device,
  by,
  onClose,
}: {
  open: boolean;
  outletId: string;
  device: DeviceAuth;
  by: { membershipId: string | null; name: string };
  onClose: () => void;
}) {
  const cups = useOutletCups(outletId, device);
  const list = cups.data?.cups ?? [];
  const openingDone = list.length > 0 && list.every((c) => c.opening);
  const [mode, setMode] = useState<Mode>();
  const shown: Mode = mode ?? (openingDone ? 'closing' : 'opening');

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Cups"
        description="Count every cup at opening and at closing. The outlet’s sheet compares it with what Counter expects."
      >
        <div className="flex flex-col gap-5">
          <Segmented
            label="What to do"
            value={shown}
            options={[
              { value: 'opening', label: 'Opening count' },
              { value: 'closing', label: 'Closing count' },
              { value: 'wasted', label: 'Wasted cups' },
            ]}
            onChange={setMode}
          />
          {cups.isPending ? (
            <p className="text-sm text-ink-2">Loading the cups…</p>
          ) : list.length === 0 ? (
            <p className="text-sm text-ink-2">
              No cups set up yet. The owner marks each cup size as a cup under Inventory.
            </p>
          ) : shown === 'wasted' ? (
            <WasteForm key="wasted" cups={list} outletId={outletId} device={device} />
          ) : (
            <CountForm
              key={shown}
              kind={shown}
              cups={list}
              outletId={outletId}
              device={device}
              by={by}
              onSaved={() => {
                setMode(shown);
              }}
            />
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}

function CountForm({
  kind,
  cups,
  outletId,
  device,
  by,
  onSaved,
}: {
  kind: CupKind;
  cups: Cup[];
  outletId: string;
  device: DeviceAuth;
  by: { membershipId: string | null; name: string };
  /** Stays on this count to show how it came out. */
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const done = cups.every((c) => c[kind]);

  const save = async () => {
    const counts = cups.map((c) => ({
      materialId: c.materialId,
      counted: Number(values[c.materialId] ?? ''),
    }));
    if (cups.some((c) => (values[c.materialId] ?? '') === '')) {
      setError('Count every size, even if it is 0.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await countCups(db, { outletId, kind, counts, by }, device);
      onSaved();
      await queryClient.invalidateQueries({ queryKey: outletCupsKey(outletId) });
      setValues({});
      toast({
        title: kind === 'opening' ? 'Opening count saved' : 'Closing count saved',
        tone: 'success',
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save. Check the internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {done ? (
        <ul className="flex flex-col divide-y divide-line border-y border-line">
          {cups.map((c) => {
            const count = c[kind];
            if (!count) return null;
            const v = verdict(count.counted, count.expected);
            return (
              <li key={c.materialId} className="flex items-baseline gap-3 py-3">
                <span className="min-w-0 flex-1 font-medium">{c.name}</span>
                <span className="num text-sm text-ink-2">
                  {count.counted} counted · {Math.round(count.expected)} expected
                </span>
                <span className={`num w-20 text-right text-sm font-semibold ${v.tone}`}>
                  {v.text}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
      {done ? (
        <p className="text-sm text-ink-2">
          Counted by {cups[0]?.[kind]?.by ?? 'staff'}. Count again below if it was wrong.
        </p>
      ) : (
        <p className="text-sm text-ink-2">
          Count what is on the shelf now, size by size. You’ll see how it compares once you save.
        </p>
      )}
      <div className="flex flex-col gap-3">
        {cups.map((c) => (
          <Input
            key={c.materialId}
            label={c.name}
            numeric
            inputMode="numeric"
            placeholder="0"
            value={values[c.materialId] ?? ''}
            onChange={(e) => {
              const next = e.target.value.replace(/\D/g, '').slice(0, 5);
              setValues((v) => ({ ...v, [c.materialId]: next }));
            }}
          />
        ))}
      </div>
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button size="lg" variant="accent" busy={busy} onClick={() => void save()}>
        {done
          ? 'Save the new count'
          : kind === 'opening'
            ? 'Save opening count'
            : 'Save closing count'}
      </Button>
    </div>
  );
}

function WasteForm({
  cups,
  outletId,
  device,
}: {
  cups: Cup[];
  outletId: string;
  device: DeviceAuth;
}) {
  const queryClient = useQueryClient();
  const [cup, setCup] = useState(cups[0]?.materialId ?? '');
  const [qty, setQty] = useState('1');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const save = async () => {
    const n = Number(qty);
    if (!Number.isInteger(n) || n < 1) {
      setError('How many cups?');
      return;
    }
    if (reason.trim() === '') {
      setError('Say why they were thrown away.');
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      await wasteCups(
        db,
        { outletId, materialId: cup, qty: n, reason: reason.trim(), clientId: uuidv7() },
        device,
      );
      await queryClient.invalidateQueries({ queryKey: outletCupsKey(outletId) });
      const name = cups.find((c) => c.materialId === cup)?.name ?? 'cup';
      toast({ title: `${String(n)} × ${name} marked wasted`, tone: 'success' });
      setQty('1');
      setReason('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t save. Check the internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-ink-2">
        A drink taken off after the kitchen made it wastes its cup by itself. Mark the rest here.
      </p>
      {/* Wraps instead of one row: with many sizes, one row squeezes the names into each other. */}
      <div
        role="radiogroup"
        aria-label="Cup"
        className="flex flex-wrap gap-1 rounded-md bg-sunken p-1"
      >
        {cups.map((c) => {
          const selected = c.materialId === cup;
          return (
            <button
              key={c.materialId}
              type="button"
              role="radio"
              aria-checked={selected}
              onClick={() => {
                setCup(c.materialId);
              }}
              className={cx(
                'min-h-12 flex-1 basis-32 rounded-sm px-3 text-sm font-medium transition-colors duration-100',
                selected ? 'bg-ink font-semibold text-canvas' : 'text-ink active:bg-surface/70',
              )}
            >
              {c.name}
            </button>
          );
        })}
      </div>
      <Input
        label="How many"
        numeric
        inputMode="numeric"
        value={qty}
        onChange={(e) => {
          setQty(e.target.value.replace(/\D/g, '').slice(0, 3));
        }}
      />
      <div className="flex flex-wrap gap-2">
        {REASONS.map((r) => (
          <Button
            key={r}
            size="lg"
            variant={reason === r ? 'accent' : 'secondary'}
            onClick={() => {
              setReason(r);
            }}
          >
            {r}
          </Button>
        ))}
      </div>
      <Input
        label="Why"
        maxLength={120}
        placeholder="e.g. Damaged"
        value={reason}
        onChange={(e) => {
          setReason(e.target.value);
        }}
      />
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button size="lg" variant="accent" busy={busy} onClick={() => void save()}>
        Mark wasted
      </Button>
    </div>
  );
}
