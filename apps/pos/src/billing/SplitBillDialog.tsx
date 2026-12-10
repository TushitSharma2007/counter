import {
  cartTotals,
  leftToSplit,
  splitCart,
  type Cart,
  type SplitPlan,
  type TakenBy,
  type TaxSettings,
} from '@repo/pos-core';
import { Button, cx, Dialog, DialogContent, formatINR, Icon, PriceTag, Segmented } from '@repo/ui';
import { Minus, Plus, QrCode, UserPlus } from 'lucide-react';
import { useState } from 'react';
import { PAYMENT_MODES } from './options.ts';
import { UpiQr } from './UpiQr.tsx';

const MOST_PEOPLE = 10;

export interface SplitPart {
  cart: Cart;
  mode: TakenBy;
}

/** One table, a bill each: put the items on people, then take each one's payment. */
export function SplitBillDialog({
  open,
  ...body
}: {
  open: boolean;
  cart: Cart;
  tax: TaxSettings;
  upi: { vpa: string; payeeName: string } | undefined;
  onClose: () => void;
  onPaid: (parts: SplitPart[]) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) body.onClose();
      }}
    >
      {open ? <SplitBody {...body} /> : null}
    </Dialog>
  );
}

function SplitBody({
  cart,
  tax,
  upi,
  onPaid,
}: {
  cart: Cart;
  tax: TaxSettings;
  upi: { vpa: string; payeeName: string } | undefined;
  onPaid: (parts: SplitPart[]) => void;
}) {
  const [people, setPeople] = useState(2);
  const [person, setPerson] = useState(0);
  const [plan, setPlan] = useState<SplitPlan>({});
  const [modes, setModes] = useState<TakenBy[]>([]);
  const [paying, setPaying] = useState(false);
  const [qrFor, setQrFor] = useState<number>();
  const [done, setDone] = useState(false);

  const left = leftToSplit(cart, plan);
  const leftCount = Object.values(left).reduce((a, b) => a + b, 0);
  const countOf = (i: number) => cart.lines.reduce((n, l) => n + (plan[l.key]?.[i] ?? 0), 0);
  const emptyHanded = Array.from({ length: people }, (_, i) => i).filter((i) => countOf(i) === 0);
  const mostPeople = Math.min(
    MOST_PEOPLE,
    cart.lines.reduce((n, l) => n + l.qty, 0),
  );
  const ready = leftCount === 0 && emptyHanded.length === 0;
  const parts = ready ? splitCart(cart, plan, people) : [];
  const totals = parts.map((p) => cartTotals(p, tax).totalPaise);
  const modeOf = (i: number): TakenBy => modes[i] ?? 'cash';

  /** This person's items so far, before any discount on the whole bill. */
  const soFar = (i: number) =>
    cart.lines.reduce((sum, l) => sum + l.unitPaise * (plan[l.key]?.[i] ?? 0), 0);

  const give = (key: string, by: number) => {
    const mine = Array.from({ length: people }, (_, i) => plan[key]?.[i] ?? 0);
    mine[person] = (mine[person] ?? 0) + by;
    setPlan({ ...plan, [key]: mine });
  };
  const giveRest = () => {
    const next: SplitPlan = { ...plan };
    for (const l of cart.lines) {
      const mine = Array.from({ length: people }, (_, i) => plan[l.key]?.[i] ?? 0);
      mine[person] = (mine[person] ?? 0) + (left[l.key] ?? 0);
      next[l.key] = mine;
    }
    setPlan(next);
  };

  if (paying && ready) {
    return (
      <DialogContent
        title={`${String(people)} bills`}
        description="Take each payment, then confirm them together."
        size="lg"
        footer={
          <>
            <Button
              variant="ghost"
              disabled={done}
              onClick={() => {
                setPaying(false);
                setQrFor(undefined);
              }}
            >
              Back to items
            </Button>
            <Button
              variant="accent"
              size="lg"
              busy={done}
              disabled={totals.some((t) => t <= 0)}
              className="sm:min-w-56"
              onClick={() => {
                setDone(true);
                onPaid(parts.map((c, i) => ({ cart: c, mode: modeOf(i) })));
              }}
            >
              All {people} paid
            </Button>
          </>
        }
      >
        <ul className="flex flex-col">
          {parts.map((part, i) => (
            <li
              key={i}
              aria-label={`Person ${String(i + 1)}`}
              className="flex flex-col gap-3 border-b border-line py-3 first:pt-0 last:border-0"
            >
              <div className="flex items-baseline justify-between gap-3">
                <p className="min-w-0">
                  <span className="font-semibold">Person {i + 1}</span>{' '}
                  <span className="text-sm text-ink-2">
                    {part.lines.map((l) => `${String(l.qty)} × ${l.name}`).join(', ')}
                  </span>
                </p>
                <PriceTag paise={totals[i] ?? 0} size="lg" />
              </div>
              <div className="flex gap-2">
                <Segmented
                  label={`Person ${String(i + 1)} pays by`}
                  className="flex-1"
                  value={modeOf(i)}
                  options={PAYMENT_MODES}
                  onChange={(mode) => {
                    setModes(parts.map((_, j) => (j === i ? mode : modeOf(j))));
                    setQrFor(mode === 'upi' ? i : undefined);
                  }}
                />
                {modeOf(i) === 'upi' && upi ? (
                  <Button
                    aria-label={`UPI QR for person ${String(i + 1)}`}
                    aria-pressed={qrFor === i}
                    className="w-tap px-0"
                    onClick={() => {
                      setQrFor(qrFor === i ? undefined : i);
                    }}
                  >
                    <Icon icon={QrCode} size={20} />
                  </Button>
                ) : null}
              </div>
              {qrFor === i && modeOf(i) === 'upi' && upi ? (
                <UpiQr
                  vpa={upi.vpa}
                  payeeName={upi.payeeName}
                  amountPaise={totals[i] ?? 0}
                  note={`${upi.payeeName} bill`}
                />
              ) : null}
            </li>
          ))}
        </ul>
      </DialogContent>
    );
  }

  return (
    <DialogContent
      title="Split by person"
      description="Pick a person, then add what they had. Each gets their own bill."
      size="lg"
      footer={
        <>
          {leftCount > 0 ? (
            <Button className="sm:mr-auto" onClick={giveRest}>
              Put the rest on Person {person + 1}
            </Button>
          ) : null}
          <Button
            variant="accent"
            size="lg"
            disabled={!ready}
            className="sm:min-w-56"
            onClick={() => {
              setPaying(true);
            }}
          >
            {leftCount > 0
              ? `${String(leftCount)} ${leftCount === 1 ? 'item' : 'items'} left`
              : emptyHanded.length > 0
                ? `Person ${String((emptyHanded[0] ?? 0) + 1)} has nothing`
                : 'Take payments'}
          </Button>
        </>
      }
    >
      <div role="group" aria-label="People" className="flex flex-wrap gap-2">
        {Array.from({ length: people }, (_, i) => (
          <button
            key={i}
            type="button"
            aria-pressed={i === person}
            onClick={() => {
              setPerson(i);
            }}
            className={cx(
              'flex min-h-14 min-w-24 flex-col justify-center rounded-md border-2 px-3 text-left',
              i === person ? 'border-ink bg-ink text-canvas' : 'border-line-strong bg-surface',
            )}
          >
            <span className="font-semibold">Person {i + 1}</span>
            <span className="num text-sm">{formatINR(soFar(i))}</span>
          </button>
        ))}
        {people < mostPeople ? (
          <Button
            className="min-h-14"
            onClick={() => {
              setPerson(people);
              setPeople(people + 1);
            }}
          >
            <Icon icon={UserPlus} size={18} />
            Add person
          </Button>
        ) : null}
        {people > 2 && countOf(people - 1) === 0 ? (
          <Button
            variant="ghost"
            className="min-h-14"
            onClick={() => {
              setPerson(Math.min(person, people - 2));
              setPeople(people - 1);
            }}
          >
            Remove Person {people}
          </Button>
        ) : null}
      </div>
      <ul>
        {cart.lines.map((line) => {
          const mine = plan[line.key]?.[person] ?? 0;
          const more = left[line.key] ?? 0;
          const detail = [line.variant?.name, ...line.modifiers.map((m) => m.name)]
            .filter(Boolean)
            .join(' · ');
          return (
            <li
              key={line.key}
              className="flex items-center gap-3 border-b border-line py-2 last:border-0"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{line.name}</p>
                <p className="truncate text-sm text-ink-2">
                  {detail ? `${detail} · ` : ''}
                  <span className="num">
                    {more > 0 ? `${String(more)} of ${String(line.qty)} left` : 'All given'}
                  </span>
                </p>
              </div>
              <Button
                aria-label={`One less ${line.name} for person ${String(person + 1)}`}
                className="w-tap px-0"
                disabled={mine === 0}
                onClick={() => {
                  give(line.key, -1);
                }}
              >
                <Icon icon={Minus} size={18} />
              </Button>
              <span className="num w-6 text-center text-md font-semibold">{mine}</span>
              <Button
                aria-label={`One more ${line.name} for person ${String(person + 1)}`}
                className="w-tap px-0"
                disabled={more === 0}
                onClick={() => {
                  give(line.key, 1);
                }}
              >
                <Icon icon={Plus} size={18} />
              </Button>
            </li>
          );
        })}
      </ul>
    </DialogContent>
  );
}
