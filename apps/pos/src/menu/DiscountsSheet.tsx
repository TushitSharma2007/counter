import { addDiscountPreset, listDiscountPresets, removeDiscountPreset } from '@repo/db';
import {
  Button,
  formatINR,
  Icon,
  Input,
  parseRupees,
  Segmented,
  Sheet,
  SheetContent,
  toast,
} from '@repo/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';

/** The café's own discounts ("Staff 20%"), one tap away at every counter. */
export function DiscountsSheet({
  open,
  orgId,
  onClose,
}: {
  open: boolean;
  orgId: string;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const presets = useQuery({
    queryKey: ['discount-presets', orgId],
    enabled: open,
    queryFn: () => listDiscountPresets(db, orgId),
  });
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'percent' | 'amount'>('percent');
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);

  // Paise for rupees; the same two decimals are basis points for a percentage.
  const amount = parseRupees(value) ?? 0;
  const tooMuch = kind === 'percent' && amount > 10_000;
  const ok = name.trim().length > 0 && amount > 0 && !tooMuch;

  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await work();
      void queryClient.invalidateQueries({ queryKey: ['discount-presets'] });
      void queryClient.invalidateQueries({ queryKey: ['menu'] });
    } catch (error) {
      const duplicate =
        error !== null && typeof error === 'object' && 'code' in error && error.code === '23505';
      toast({
        title: duplicate ? 'A discount with that name already exists' : 'Couldn’t save',
        tone: 'danger',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        title="Discounts"
        description="One tap on the billing screen. A cashier still needs a manager’s PIN above 10%."
      >
        <form
          className="flex flex-col gap-3 border-b border-line pb-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            void run(async () => {
              await addDiscountPreset(db, orgId, { name, kind, value: amount });
              setName('');
              setValue('');
            });
          }}
        >
          <Input
            label="Name"
            placeholder="Staff"
            value={name}
            maxLength={40}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
          <Segmented
            label="Discount as"
            value={kind}
            options={[
              { value: 'percent', label: 'Percent' },
              { value: 'amount', label: 'Rupees' },
            ]}
            onChange={setKind}
          />
          <div className="flex items-end gap-2">
            <Input
              label={kind === 'percent' ? 'Percent off' : 'Rupees off'}
              placeholder={kind === 'percent' ? '20' : '50'}
              inputMode="decimal"
              className="flex-1"
              value={value}
              {...(tooMuch ? { error: 'At most 100%' } : {})}
              onChange={(e) => {
                setValue(e.target.value);
              }}
            />
            <Button type="submit" variant="primary" busy={busy} disabled={!ok}>
              Add
            </Button>
          </div>
        </form>
        {presets.data?.length === 0 ? (
          <p className="py-6 text-ink-2">
            No discounts yet. Add the ones you give often, like staff or a nearby college.
          </p>
        ) : null}
        <ul>
          {presets.data?.map((p) => (
            <li
              key={p.id}
              className="flex items-center gap-3 border-b border-line py-2 last:border-0"
            >
              <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
              <span className="num">
                {p.kind === 'percent' ? `${String(p.value / 100)}%` : formatINR(p.value)}
              </span>
              <Button
                variant="ghost"
                aria-label={`Remove ${p.name}`}
                className="w-tap px-0 text-danger"
                disabled={busy}
                onClick={() => {
                  void run(() => removeDiscountPreset(db, p.id));
                }}
              >
                <Icon icon={Trash2} size={18} />
              </Button>
            </li>
          ))}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
