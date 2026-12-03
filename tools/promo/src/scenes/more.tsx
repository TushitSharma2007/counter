// Counter scenes added in December 2026: discounts and notes, the cash drawer and log book,
// reports, inventory, profit and loss, customers, and running everywhere. Built from @repo/ui.
import { cx, formatINR, PriceTag, StatusPill } from '@repo/ui';
import { Check, Download, FileSpreadsheet, Laptop, Smartphone, Tablet } from 'lucide-react';
import { interpolate, useCurrentFrame } from 'remotion';
import { easeOut, lerp, useProgress, useSettle } from '../lib/anim.ts';
import { Chapter } from '../lib/ui.tsx';
import type { Segment } from '../timeline.ts';
import { wordAt } from './counter.tsx';

const rise = (t: number, px = 16) => ({ opacity: t, transform: `translateY(${(1 - t) * px}px)` });

function Row({
  label,
  value,
  strong,
  tone,
  t = 1,
}: {
  label: string;
  value: string;
  strong?: boolean;
  tone?: 'success' | 'danger';
  t?: number;
}) {
  return (
    <div
      className={cx(
        'flex items-baseline justify-between border-b border-line py-2.5 last:border-0',
        strong && 'font-semibold',
      )}
      style={rise(t, 10)}
    >
      <span className="text-[15px]">{label}</span>
      <span
        className={cx(
          'num text-[15px]',
          strong && 'font-display text-[19px]',
          tone === 'success' && 'text-success',
          tone === 'danger' && 'text-danger',
        )}
      >
        {value}
      </span>
    </div>
  );
}

// --- Discounts, notes and tables -------------------------------------------------------------

export function DiscountScene({ seg }: { seg: Segment }) {
  const frame = useCurrentFrame();
  const note = useProgress(8, 12);
  const off = useProgress(wordAt(seg, 4), 14);
  const pin = wordAt(seg, 11); // "...needs a manager's PIN."
  const digits = [pin, pin + 4, pin + 8, pin + 12].filter((d) => frame >= d).length;
  const approved = frame >= pin + 16;
  const total = Math.round(lerp(off, 13_700, 10_960));

  return (
    <>
      <Chapter product="Counter" title="Table 4, dine-in" />
      <div className="absolute top-[108px] right-6 left-6">
        <div className="border-b border-line py-2.5">
          <div className="flex justify-between text-[15px] font-semibold">
            <span>Masala Chai × 2</span>
            <span className="num">₹98</span>
          </div>
          <p className="text-[13px] text-ink" style={rise(note, 6)}>
            Note: Less sugar
          </p>
        </div>
        <div className="flex justify-between border-b border-line py-2.5 text-[15px] font-semibold">
          <span>Veg Puff</span>
          <span className="num">₹39</span>
        </div>
        <dl className="mt-3 text-[14px]">
          <div className="flex justify-between py-1">
            <dt className="text-ink-2">Items (3)</dt>
            <dd className="num">₹137.00</dd>
          </div>
          <div className="flex justify-between py-1" style={rise(off, 8)}>
            <dt className="text-ink-2">Discount (Staff), 20%</dt>
            <dd className="num text-success">−₹27.40</dd>
          </div>
          <div className="flex justify-between py-1" style={{ opacity: off }}>
            <dt className="text-ink-2">CGST + SGST 2.5% on ₹104.38</dt>
            <dd className="num text-ink-2">₹5.22</dd>
          </div>
        </dl>
        <div className="mt-2 flex items-baseline justify-between border-t border-line-strong pt-3">
          <span className="text-[16px] font-semibold">Total</span>
          <PriceTag
            paise={Math.round(total / 100) * 100}
            size="lg"
            className="!text-[30px] font-semibold"
          />
        </div>
        <div
          className="mt-5 flex items-center gap-3 rounded-lg border border-line bg-surface p-3"
          style={rise(useProgress(pin - 6, 10))}
        >
          <span className="grid size-9 place-items-center rounded-full bg-sunken font-display text-[14px] font-semibold text-ink-2">
            RM
          </span>
          <span className="flex-1 text-[14px]">
            Rohan Mehta <span className="text-ink-2">· manager PIN</span>
          </span>
          {approved ? (
            <StatusPill tone="success" className="!h-6">
              Approved
            </StatusPill>
          ) : (
            <span className="flex gap-1.5">
              {[0, 1, 2, 3].map((d) => (
                <span
                  key={d}
                  className={cx(
                    'size-3 rounded-full border-2',
                    d < digits ? 'border-ink bg-ink' : 'border-line-strong',
                  )}
                />
              ))}
            </span>
          )}
        </div>
      </div>
    </>
  );
}

// --- Cash drawer and log book ----------------------------------------------------------------

export function DrawerScene({ seg }: { seg: Segment }) {
  const page = useSettle(wordAt(seg, 7), 120); // "...the day goes into a log book"
  const short = useProgress(wordAt(seg, 13), 12);
  return (
    <>
      <Chapter product="Counter" title="Log book · Arera Colony" />
      <div className="absolute top-[108px] right-6 left-6">
        <p className="text-[13px] text-ink-2">Tuesday, 2 December</p>
        <p className="font-display text-[26px] font-semibold">T1 · Counter tablet</p>
        <p className="text-[13px] text-ink-2">Opened 8:02 am by Priya · Closed 10:41 pm</p>
        <div className="mt-3 rounded-lg border border-line bg-surface px-4" style={rise(page, 24)}>
          <Row label="Opening cash" value="₹2,000" />
          <Row label="Cash sales" value="+ ₹12,400" t={useProgress(10, 10)} />
          <Row label="Milk from Sanchi Dairy" value="− ₹450" t={useProgress(16, 10)} />
          <Row label="Expected in drawer" value="₹13,950" strong t={useProgress(22, 10)} />
          <Row label="Counted" value="₹13,900" t={useProgress(wordAt(seg, 11), 10)} />
          <Row label="Difference" value="₹50 short" strong tone="danger" t={short} />
        </div>
      </div>
    </>
  );
}

// --- Reports ---------------------------------------------------------------------------------

const ITEMS = [
  ['Cold Coffee', 182, 27_11_800],
  ['Masala Chai', 241, 11_80_900],
  ['Hazelnut Latte', 96, 17_18_400],
  ['Veg Puff', 155, 6_04_500],
] as const;

export function ReportsScene({ seg }: { seg: Segment }) {
  const download = useProgress(wordAt(seg, 9), 12); // "...Excel or PDF"
  const tabs = ['By day', 'Items', 'Staff', 'Hours', 'GST'];
  const active = Math.min(4, Math.floor(useCurrentFrame() / 14));
  return (
    <>
      <Chapter product="Counter" title="Reports · this month" />
      <div className="absolute top-[108px] right-6 left-6">
        <div className="flex gap-4 border-b border-line text-[13px]">
          {tabs.map((t, i) => (
            <span
              key={t}
              className={cx(
                'pb-2',
                i === active ? 'border-b-2 border-accent font-semibold' : 'text-ink-2',
              )}
            >
              {t}
            </span>
          ))}
        </div>
        <table className="mt-3 w-full text-[14px]">
          <thead>
            <tr className="text-left text-[11px] tracking-wide text-ink-2 uppercase">
              <th className="pb-1.5 font-medium">Item</th>
              <th className="pb-1.5 text-right font-medium">Qty</th>
              <th className="pb-1.5 text-right font-medium">Net sales</th>
            </tr>
          </thead>
          <tbody>
            {ITEMS.map(([name, qty, paise], i) => (
              <tr
                key={name}
                className="border-t border-line"
                style={rise(useProgress(4 + i * 5, 10), 8)}
              >
                <td className="py-2">{name}</td>
                <td className="num py-2 text-right">{qty}</td>
                <td className="num py-2 text-right">{formatINR(paise)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-5 flex gap-2" style={rise(download)}>
          <span className="flex h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-[14px]">
            <FileSpreadsheet size={16} strokeWidth={1.75} /> sales-by-item.csv
          </span>
          <span className="flex h-10 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-[14px]">
            <Download size={16} strokeWidth={1.75} /> PDF
          </span>
        </div>
      </div>
    </>
  );
}

// --- Inventory ---------------------------------------------------------------------------------

export function InventoryScene({ seg }: { seg: Segment }) {
  const frame = useCurrentFrame();
  const sale = wordAt(seg, 5); // "...with every sale"
  const used = interpolate(frame, [sale, sale + 16], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
    easing: easeOut,
  });
  const low = frame >= wordAt(seg, 10);
  const milk = lerp(used, 4.2, 1.9);
  return (
    <>
      <Chapter product="Counter" title="Inventory · stock" />
      <div className="absolute top-[108px] right-6 left-6">
        <div className="rounded-lg border border-line bg-surface p-4">
          <p className="text-[13px] text-ink-2">Recipe · Café Latte (Large)</p>
          <p className="mt-1 text-[15px]">18 g coffee beans · 300 ml milk · 1 cup</p>
          <p className="num mt-1 text-[13px] text-ink-2">Costs ₹38.40 · 81% margin</p>
        </div>
        <ul className="mt-4">
          {[
            ['Coffee beans', `${lerp(used, 3.4, 3.1).toFixed(1)} kg`, false],
            ['Full cream milk', `${milk.toFixed(1)} L`, low],
            ['Paper cups, 350 ml', `${Math.round(lerp(used, 640, 628))} pcs`, false],
          ].map(([name, qty, isLow]) => (
            <li
              key={String(name)}
              className="flex items-center justify-between border-b border-line py-3 last:border-0"
            >
              <span className="text-[15px] font-medium">
                {name}
                {isLow ? (
                  <StatusPill tone="danger" className="ml-2 !h-6">
                    Low
                  </StatusPill>
                ) : null}
              </span>
              <span className={cx('num text-[15px]', isLow && 'text-danger')}>{qty}</span>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

// --- Profit and loss -------------------------------------------------------------------------

export function ProfitScene({ seg }: { seg: Segment }) {
  const profit = useProgress(wordAt(seg, 6), 18); // "...your real profit"
  return (
    <>
      <Chapter product="Counter" title="Profit & loss · November" />
      <div className="absolute top-[108px] right-6 left-6 rounded-lg border border-line bg-surface px-4">
        <Row label="Net sales (without GST)" value="₹4,21,600" strong />
        <Row label="Cost of items sold" value="− ₹1,18,900" t={useProgress(6, 10)} />
        <Row label="Rent" value="− ₹45,000" t={useProgress(10, 10)} />
        <Row label="Salaries" value="− ₹96,000" t={useProgress(14, 10)} />
        <Row label="Electricity, gas, internet" value="− ₹14,300" t={useProgress(18, 10)} />
        <Row
          label="Net profit"
          value={formatINR(Math.round(lerp(profit, 0, 1_47_400_00) / 100) * 100)}
          strong
          tone="success"
          t={profit}
        />
      </div>
    </>
  );
}

// --- Customers -------------------------------------------------------------------------------

export function CustomersScene({ seg }: { seg: Segment }) {
  const frame = useCurrentFrame();
  const typed = '9899722982'.slice(0, Math.max(0, Math.floor((frame - 6) / 2)));
  const greet = useSettle(wordAt(seg, 6), 140); // "...by name"
  return (
    <>
      <Chapter product="Counter" title="New bill" />
      <div className="absolute top-[108px] right-6 left-6">
        <div className="flex h-12 items-center gap-2 rounded-md border border-accent bg-surface px-3 text-[16px]">
          <span className="text-ink-2">+91</span>
          <span className="num">{typed}</span>
        </div>
        <p className="mt-2 text-[15px]" style={rise(greet, 8)}>
          <span className="font-semibold">Kabir Malhotra</span>
          <span className="text-ink-2"> · 14 visits · last 3 days ago</span>
        </p>
        <div className="mt-5 rounded-lg border border-line bg-surface p-4" style={rise(greet, 20)}>
          <div className="flex items-center gap-2">
            <StatusPill tone="success" className="!h-6">
              Regular
            </StatusPill>
            <span className="num text-[13px] text-ink-2">Spent ₹6,240 · average ₹446</span>
          </div>
          <p className="mt-2 text-[14px] text-ink-2">Note: less sugar, always.</p>
        </div>
      </div>
    </>
  );
}

// --- Runs everywhere -------------------------------------------------------------------------

export function EverywhereScene({ seg }: { seg: Segment }) {
  const updated = useProgress(wordAt(seg, 11), 12); // "...it updates itself"
  const devices = [
    [Tablet, 'Counter tablet', 'Android app'],
    [Smartphone, 'Owner’s phone', 'Android, iPhone'],
    [Laptop, 'Back office PC', 'Windows app'],
  ] as const;
  return (
    <>
      <Chapter product="Counter" title="One app, every device" />
      <div className="absolute top-[108px] right-6 left-6 flex flex-col gap-3">
        {devices.map(([DeviceIcon, name, how], i) => (
          <div
            key={name}
            className="flex items-center gap-4 rounded-lg border border-line bg-surface p-4"
            style={rise(useProgress(4 + i * 6, 12), 18)}
          >
            <span className="grid size-12 place-items-center rounded-md bg-sunken text-ink-2">
              <DeviceIcon size={24} strokeWidth={1.75} />
            </span>
            <span className="flex-1">
              <span className="block text-[16px] font-semibold">{name}</span>
              <span className="block text-[13px] text-ink-2">{how}</span>
            </span>
          </div>
        ))}
        <p
          className="mt-2 flex items-center gap-2 text-[15px] text-success"
          style={rise(updated, 8)}
        >
          <Check size={16} strokeWidth={2.25} /> Updated to the latest version
        </p>
      </div>
    </>
  );
}
