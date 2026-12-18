// Sales target on the dashboard: the day against its target (its own, or a seventh of the week's),
// and the week so far against the week's. The owner sets the week's (from Sunday) and any one
// day's, per outlet.
import { fetchSalesTargets, setDayTarget, setSalesTarget, type OutletTarget } from '@repo/db';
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
import { useQuery, useQueryClient } from '@tanstack/react-query';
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

/** The day's target for one outlet: its own, else a seventh of the week's; null with neither. */
const targetOfDay = (t: OutletTarget) =>
  t.dayTargetPaise ?? (t.weekTargetPaise === null ? null : dayTarget(t.weekTargetPaise));

export function TargetSection({
  targets,
  outletId,
  day,
  dayLabel,
  canSet,
  onSet,
  onSetDay,
}: {
  targets: OutletTarget[];
  /** One outlet, or '' for all of them. */
  outletId: string;
  day: string;
  /** "Today" or "Yesterday". */
  dayLabel: string;
  canSet: boolean;
  onSet: () => void;
  onSetDay: () => void;
}) {
  const shown = targets.filter((t) => outletId === '' || t.outletId === outletId);
  const withTarget = shown.filter((t) => t.weekTargetPaise !== null);
  const week = withTarget.reduce((s, t) => s + (t.weekTargetPaise ?? 0), 0);
  const weekSales = withTarget.reduce((s, t) => s + t.weekSalesPaise, 0);
  const withDay = shown.filter((t) => targetOfDay(t) !== null);
  const dayTotal = withDay.reduce((s, t) => s + (targetOfDay(t) ?? 0), 0);
  const daySales = withDay.reduce((s, t) => s + t.daySalesPaise, 0);
  const ownDay = withDay.filter((t) => t.dayTargetPaise !== null).length;
  const carried = withTarget.some((t) => !t.setThisWeek);
  const pace = weekPace(week, day);
  const ahead = weekSales - pace;

  return (
    <section aria-label="Sales target" className="flex flex-col gap-4 border-b border-line pb-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold">Sales target</h2>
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
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onSetDay}>
              Day target
            </Button>
            <Button variant="secondary" onClick={onSet}>
              {withTarget.length > 0 ? 'Week target' : 'Set week target'}
            </Button>
          </div>
        ) : null}
      </div>
      {withDay.length === 0 && withTarget.length === 0 ? (
        <p className="text-ink-2">
          {canSet
            ? 'No target yet. Set one for the week, or for one day, and each day shows how close it got.'
            : 'The owner hasn’t set a target.'}
        </p>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          {withDay.length > 0 ? (
            <Meter
              label={dayLabel}
              salesPaise={daySales}
              targetPaise={dayTotal}
              note={
                ownDay === 0
                  ? 'a seventh of the week'
                  : ownDay === withDay.length
                    ? 'set for the day'
                    : `${String(ownDay)} of ${String(withDay.length)} set for the day`
              }
            />
          ) : null}
          {withTarget.length > 0 ? (
            <Meter
              label="Week so far"
              salesPaise={weekSales}
              targetPaise={week}
              note={
                ahead >= 0
                  ? `${formatINR(ahead)} ahead of pace`
                  : `${formatINR(-ahead)} behind pace`
              }
            />
          ) : null}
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

/** The owner sets each outlet's target for one day; blank goes back to a seventh of the week's. */
export function DayTargetSheet({
  open,
  orgId,
  day,
  onClose,
}: {
  open: boolean;
  orgId: string;
  /** The day the sheet opens on; the owner can pick another. */
  day: string;
  onClose: () => void;
}) {
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {open ? <DayTargetForm orgId={orgId} start={day} onClose={onClose} /> : null}
    </Sheet>
  );
}

function DayTargetForm({
  orgId,
  start,
  onClose,
}: {
  orgId: string;
  start: string;
  onClose: () => void;
}) {
  const [day, setDay] = useState(start);
  const targets = useQuery({
    queryKey: ['sales-summary', orgId, 'targets', day],
    queryFn: () => fetchSalesTargets(db, orgId, day),
  });
  return (
    <SheetContent
      side="right"
      title="Day target"
      description="Sales to reach on one day, such as a busy Saturday. That day is measured against it instead of a seventh of the week’s."
    >
      <div className="flex flex-col gap-4">
        <Input
          label="Day"
          type="date"
          value={day}
          onChange={(e) => {
            if (e.target.value) setDay(e.target.value);
          }}
        />
        {targets.data ? (
          <DayTargetFields
            key={day}
            orgId={orgId}
            day={day}
            targets={targets.data}
            onClose={onClose}
          />
        ) : (
          <p className="text-ink-2">
            {targets.isError ? 'Couldn’t load the targets.' : 'Loading…'}
          </p>
        )}
      </div>
    </SheetContent>
  );
}

function DayTargetFields({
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
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      targets.map((t) => [
        t.outletId,
        t.dayTargetPaise === null ? '' : rupeesText(t.dayTargetPaise),
      ]),
    ),
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const changes: { outletId: string; paise: number | null }[] = [];
    for (const t of targets) {
      const text = values[t.outletId]?.trim() ?? '';
      if (text === '') {
        if (t.dayTargetPaise !== null) changes.push({ outletId: t.outletId, paise: null });
        continue;
      }
      const paise = parseRupees(text);
      if (paise === undefined || paise <= 0) {
        setError(`Check the target for ${t.outletName}.`);
        return;
      }
      if (paise !== t.dayTargetPaise) changes.push({ outletId: t.outletId, paise });
    }
    setBusy(true);
    try {
      for (const c of changes) {
        await setDayTarget(db, { orgId, outletId: c.outletId, day, targetPaise: c.paise });
      }
      toast({
        title: 'Day target saved',
        description: dayFmt.format(asDate(day)),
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
    <>
      {targets.map((t) => (
        <Input
          key={t.outletId}
          label={t.outletName}
          inputMode="decimal"
          placeholder="15000"
          hint={
            t.weekTargetPaise === null
              ? 'Leave blank for no target that day'
              : `Leave blank to use a seventh of the week: ${formatINR(dayTarget(t.weekTargetPaise))}`
          }
          value={values[t.outletId] ?? ''}
          onChange={(e) => {
            setValues({ ...values, [t.outletId]: e.target.value });
            setError(undefined);
          }}
        />
      ))}
      {error ? <p className="text-sm text-danger">{error}</p> : null}
      <Button variant="accent" size="lg" busy={busy} className="w-full" onClick={() => void save()}>
        Save
      </Button>
    </>
  );
}
