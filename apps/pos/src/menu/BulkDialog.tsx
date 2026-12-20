// One change to every picked item: move to a category, set GST, set the food mark, or raise or
// lower prices (by % or ₹, to whole rupees, sizes too). Shows a few items before and after.
import {
  bulkUpdateItems,
  GST_SLABS_BP,
  type BulkItemChange,
  type FoodType,
  type Menu,
  type MenuItem,
} from '@repo/db';
import {
  Button,
  Dialog,
  DialogContent,
  formatINR,
  Input,
  Segmented,
  Select,
  toast,
} from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bulkPrice } from './bulk-price.ts';

export type BulkKind = 'category' | 'gst' | 'food' | 'price';

const TITLES: Record<BulkKind, string> = {
  category: 'Move to a category',
  gst: 'Set the GST rate',
  food: 'Set the food mark',
  price: 'Change prices',
};

export function BulkDialog({
  kind,
  menu,
  items,
  onClose,
  onDone,
}: {
  kind: BulkKind | undefined;
  menu: Menu;
  items: MenuItem[];
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog
      open={kind !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {kind ? (
        <Body key={kind} kind={kind} menu={menu} items={items} onClose={onClose} onDone={onDone} />
      ) : null}
    </Dialog>
  );
}

function Body({
  kind,
  menu,
  items,
  onClose,
  onDone,
}: {
  kind: BulkKind;
  menu: Menu;
  items: MenuItem[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [categoryId, setCategoryId] = useState(menu.categories[0]?.id ?? '');
  const [gst, setGst] = useState('500');
  const [food, setFood] = useState<FoodType>('veg');
  const [by, setBy] = useState<'pct' | 'rupees'>('pct');
  const [direction, setDirection] = useState<'up' | 'down'>('up');
  const [amount, setAmount] = useState('');
  const [busy, setBusy] = useState(false);

  const value = Number(amount);
  const valid = amount.trim() !== '' && Number.isFinite(value) && value > 0;
  const sign = direction === 'up' ? 1 : -1;
  const priceChange =
    by === 'pct' ? { pct: sign * value } : { stepPaise: sign * Math.round(value * 100) };
  const n = items.length;

  const change = (): BulkItemChange | undefined => {
    switch (kind) {
      case 'category':
        return categoryId ? { categoryId } : undefined;
      case 'gst':
        return { taxRateBp: Number(gst) };
      case 'food':
        return { food };
      case 'price':
        if (!valid || (by === 'pct' && direction === 'down' && value >= 100)) return undefined;
        return by === 'pct'
          ? { pricePct: sign * value }
          : { priceStepPaise: sign * Math.round(value * 100) };
    }
  };

  const save = async () => {
    const c = change();
    if (!c) return;
    setBusy(true);
    try {
      const changed = await bulkUpdateItems(
        db,
        menu.orgId,
        items.map((i) => i.id),
        c,
      );
      toast({
        title: `${String(changed)} ${changed === 1 ? 'item' : 'items'} changed`,
        tone: 'success',
      });
      onDone();
    } catch (e) {
      toast({
        title: 'Couldn’t change them',
        description: e instanceof Error ? e.message : 'Check your connection and try again.',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={TITLES[kind]}
      description={`For ${String(n)} ${n === 1 ? 'item' : 'items'}.`}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="accent"
            disabled={busy || change() === undefined}
            onClick={() => void save()}
          >
            {busy ? 'Saving…' : `Change ${String(n)} ${n === 1 ? 'item' : 'items'}`}
          </Button>
        </>
      }
    >
      {kind === 'category' ? (
        <Select
          label="Category"
          value={categoryId}
          options={menu.categories.map((c) => ({ value: c.id, label: c.name }))}
          onChange={(e) => {
            setCategoryId(e.target.value);
          }}
        />
      ) : null}
      {kind === 'gst' ? (
        <Select
          label="GST rate"
          value={gst}
          options={GST_SLABS_BP.map((bp) => ({ value: String(bp), label: `${String(bp / 100)}%` }))}
          onChange={(e) => {
            setGst(e.target.value);
          }}
        />
      ) : null}
      {kind === 'food' ? (
        <Segmented
          label="Food mark"
          value={food}
          options={[
            { value: 'veg', label: 'Veg' },
            { value: 'egg', label: 'Egg' },
            { value: 'nonveg', label: 'Non-veg' },
          ]}
          onChange={setFood}
        />
      ) : null}
      {kind === 'price' ? (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Segmented
              label="Raise or lower"
              value={direction}
              options={[
                { value: 'up', label: 'Raise' },
                { value: 'down', label: 'Lower' },
              ]}
              onChange={setDirection}
            />
            <Segmented
              label="By"
              value={by}
              options={[
                { value: 'pct', label: 'By %' },
                { value: 'rupees', label: 'By ₹' },
              ]}
              onChange={setBy}
            />
          </div>
          <Input
            label={by === 'pct' ? 'Percentage' : 'Rupees'}
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value.replace(/[^\d.]/g, ''));
            }}
          />
          {valid ? (
            <ul className="num text-sm" aria-label="New prices">
              {items.slice(0, 4).map((i) => (
                <li key={i.id} className="flex justify-between gap-3 border-b border-line py-1.5">
                  <span className="truncate">{i.name}</span>
                  <span className="shrink-0 text-ink-2">
                    {i.variants.length > 0
                      ? i.variants
                          .map(
                            (v) =>
                              `${v.name.charAt(0)} ${formatINR(bulkPrice(v.basePricePaise, priceChange))}`,
                          )
                          .join(' · ')
                      : `${formatINR(i.basePricePaise)} → ${formatINR(bulkPrice(i.basePricePaise, priceChange))}`}
                  </span>
                </li>
              ))}
              {n > 4 ? <li className="pt-1.5 text-ink-2">and {n - 4} more</li> : null}
            </ul>
          ) : null}
          <p className="text-sm text-ink-2">
            Menu prices change, rounded to whole rupees. Outlet prices set on an item stay as they
            are. The change goes in the audit log.
          </p>
        </div>
      ) : null}
    </DialogContent>
  );
}
