// Weekly sales target on the dashboard: the day against a seventh of the week's target, and the
// week so far against all of it. The owner sets it for the week (from Sunday), per outlet.
import { setSalesTarget, type OutletTarget } from '@repo/db';
import { dayTarget, percentOf, weekPace, weekStart } from '@repo/pos-core';
import {
  Button,
  cx,
  formatINR,
  Input,
  parseRupees,
  rupeesText,
  Sheet,
  SheetContent,
  toast,
} from '@repo/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { db } from '../lib/db.ts';

const dayFmt = new Intl.DateTimeFormat('en-IN', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

function Meter({
  label,
  salesPaise,
  targetPaise,
  note,
}: {
  label: string;
  salesPaise: number;
  targetPaise: number;
  note?: string | undefined;
}) {
  const pct = percentOf(salesPaise, targetPaise);
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-ink-2">{label}</span>
        <span className={cx('num font-semibold', pct >= 100 && 'text-success')}>{pct}%</span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(pct, 100)}
        className="h-2 overflow-hidden rounded-full bg-sunken"
      >
        <div
          className={cx('h-full rounded-full', pct >= 100 ? 'bg-success' : 'bg-accent')}
          style={{ width: `${String(Math.min(pct, 100))}%` }}
        />
      </div>
      <p className="num text-sm text-ink-2">
        {formatINR(salesPaise)} of {formatINR(targetPaise)}
        {note ? ` · ${note}` : ''}
      </p>
    </div>
  );
}

export function TargetSection({
  targets,
  outletId,
  day,
  dayLabel,
  canSet,
  onSet,
}: {
  targets: OutletTarget[];
  /** One outlet, or '' for all of them. */
  outletId: string;
  day: string;
  /** "Today" or "Yesterday". */
  dayLabel: string;
  canSet: boolean;
  onSet: () => void;
}) {
  const shown = targets.filter((t) => outletId === '' || t.outletId === outletId);
  const withTarget = shown.filter((t) => t.weekTargetPaise !== null);
  const week = withTarget.reduce((s, t) => s + (t.weekTargetPaise ?? 0), 0);
  const daySales = withTarget.reduce((s, t) => s + t.daySalesPaise, 0);
  const weekSales = withTarget.reduce((s, t) => s + t.weekSalesPaise, 0);
  const carried = withTarget.some((t) => !t.setThisWeek);
  const pace = weekPace(week, day);
  const ahead = weekSales - pace;

  return (
    <section aria-label="Weekly target" className="flex flex-col gap-4 border-b border-line pb-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Weekly target</h2>
          <p className="text-sm text-ink-2">
            Week from {dayFmt.format(asDate(weekStart(day)))}
            {withTarget.length > 0 ? ` · ${formatINR(week)}` : ''}
            {carried ? ' · same as last week' : ''}
            {outletId === '' && withTarget.length > 0 && withTarget.length < shown.length
              ? ` · ${String(withTarget.length)} of ${String(shown.length)} outlets`
              : ''}
          </p>
        </div>
        {canSet ? (
          <Button variant="secondary" onClick={onSet}>
            {withTarget.length > 0 ? 'Change target' : 'Set target'}
          </Button>
        ) : null}
      </div>
      {withTarget.length === 0 ? (
        <p className="text-ink-2">
          {canSet
            ? 'No target for this week. Set one, and each day shows how close it got.'
            : 'The owner hasn’t set a target for this week.'}
        </p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <Meter label={dayLabel} salesPaise={daySales} targetPaise={dayTarget(week)} />
          <Meter
            label="Week so far"
            salesPaise={weekSales}
            targetPaise={week}
            note={
              ahead >= 0 ? `${formatINR(ahead)} ahead of pace` : `${formatINR(-ahead)} behind pace`
            }
          />
        </div>
      )}
    </section>
  );
}

export function TargetSheet({
  open,
  orgId,
  day,
  targets,
  onClose,
}: {
  open: boolean;
  orgId: string;
  day: string;
  targets: OutletTarget[];
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {open ? <TargetForm orgId={orgId} day={day} targets={targets} onClose={onClose} /> : null}
    </Sheet>
  );
}

function TargetForm({
  orgId,
  day,
  targets,
  onClose,
}: {
  orgId: string;
  day: string;
  targets: OutletTarget[];
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const week = weekStart(day);
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      targets.map((t) => [
        t.outletId,
        t.weekTargetPaise === null ? '' : rupeesText(t.weekTargetPaise),
      ]),
    ),
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const changes: { outletId: string; paise: number }[] = [];
    for (const t of targets) {
      const text = values[t.outletId]?.trim() ?? '';
      if (text === '') continue;
      const paise = parseRupees(text);
      if (paise === undefined || paise <= 0) {
        setError(`Check the target for ${t.outletName}.`);
        return;
      }
      if (!t.setThisWeek || paise !== t.weekTargetPaise)
        changes.push({ outletId: t.outletId, paise });
    }
    setBusy(true);
    try {
      for (const c of changes) {
        await setSalesTarget(db, {
          orgId,
          outletId: c.outletId,
          weekStart: week,
          targetPaise: c.paise,
        });
      }
      toast({
        title: 'Target saved',
        description: `Week from ${dayFmt.format(asDate(week))}`,
        tone: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['sales-summary', orgId] });
      onClose();
    } catch {
      setError('Couldn’t save. Check your connection and try again.');
      setBusy(false);
    }
  };

  return (
    <SheetContent
      side="right"
      title="Weekly target"
      description={`Sales to reach in the week from ${dayFmt.format(asDate(week))} to Saturday. Each day is measured against a seventh of it.`}
      footer={
        <Button
          variant="accent"
          size="lg"
          busy={busy}
          className="w-full"
          onClick={() => void save()}
        >
          Save
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        {targets.map((t) => {
          const paise = parseRupees(values[t.outletId] ?? '');
          return (
            <Input
              key={t.outletId}
              label={t.outletName}
              inputMode="decimal"
              placeholder="70000"
              hint={
                paise !== undefined && paise > 0
                  ? `${formatINR(dayTarget(paise))} a day`
                  : 'Leave blank for no target'
              }
              value={values[t.outletId] ?? ''}
              onChange={(e) => {
                setValues({ ...values, [t.outletId]: e.target.value });
                setError(undefined);
              }}
            />
          );
        })}
        {error ? <p className="text-sm text-danger">{error}</p> : null}
      </div>
    </SheetContent>
  );
}
