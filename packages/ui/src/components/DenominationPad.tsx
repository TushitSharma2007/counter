import { Minus, Plus } from 'lucide-react';
import { cx } from '../cx.ts';
import { formatINR } from '../logic/money.ts';
import { Icon } from './Icon.tsx';

export interface DenominationPadProps {
  /** Names the whole count for screen readers, e.g. "Cash counted at close". */
  label: string;
  /** Rupee values of notes and coins, largest first. */
  denominations: readonly number[];
  /** How many of each, keyed by the rupee value. */
  value: Partial<Record<string, number>>;
  onChange: (next: Partial<Record<string, number>>) => void;
  className?: string;
}

const MAX = 99_999;

/**
 * Counting a drawer note by note: one row per note or coin, a big minus and plus for a quick
 * tap, or type the count. Each row shows what it adds up to.
 */
export function DenominationPad({
  label,
  denominations,
  value,
  onChange,
  className,
}: DenominationPadProps) {
  const set = (rupees: number, n: number) => {
    const count = Math.max(0, Math.min(MAX, Math.trunc(n)));
    onChange({ ...value, [String(rupees)]: count });
  };

  return (
    <div role="group" aria-label={label} className={cx('flex flex-col', className)}>
      {denominations.map((rupees) => {
        const n = value[String(rupees)] ?? 0;
        return (
          <div
            key={rupees}
            className="grid grid-cols-[4.5rem_auto_1fr] items-center gap-3 border-b border-line py-1.5 last:border-0"
          >
            <span className="num font-display text-lg font-semibold">₹{rupees}</span>
            <div className="flex items-center">
              <button
                type="button"
                aria-label={`One less ₹${rupees}`}
                disabled={n === 0}
                onClick={() => {
                  set(rupees, n - 1);
                }}
                className="grid size-12 place-items-center rounded-l-md border border-line-strong bg-surface active:bg-sunken disabled:text-ink-3"
              >
                <Icon icon={Minus} size={18} />
              </button>
              <input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                aria-label={`₹${rupees} count`}
                value={n === 0 ? '' : String(n)}
                placeholder="0"
                onFocus={(e) => {
                  e.currentTarget.select();
                }}
                onChange={(e) => {
                  const digits = e.target.value.replace(/\D/g, '').slice(0, 5);
                  set(rupees, digits === '' ? 0 : Number(digits));
                }}
                className="num h-12 w-16 border-y border-line-strong bg-canvas text-center text-lg font-medium outline-none placeholder:text-ink-3 focus:border-ink"
              />
              <button
                type="button"
                aria-label={`One more ₹${rupees}`}
                onClick={() => {
                  set(rupees, n + 1);
                }}
                className="grid size-12 place-items-center rounded-r-md border border-line-strong bg-surface active:bg-sunken"
              >
                <Icon icon={Plus} size={18} />
              </button>
            </div>
            <span className={cx('num text-right', n === 0 ? 'text-ink-3' : 'font-medium')}>
              {formatINR(n * rupees * 100)}
            </span>
          </div>
        );
      })}
    </div>
  );
}
