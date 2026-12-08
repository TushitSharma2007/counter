import { saveRecipe, type Material, type RecipeLine } from '@repo/db';
import { Button, Dialog, DialogContent, formatINR, Icon, Input, Select } from '@repo/ui';
import { Plus, X } from 'lucide-react';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { margin, percent, recipeCost } from '@repo/pos-core';
import { smallUnit } from '../lib/units.ts';

/** What gets a recipe: an item (or one of its sizes), or an add-on. */
export interface RecipeTarget {
  title: string;
  /** Selling price, to show the margin. */
  pricePaise: number;
  /** The price without GST, when known: what food cost is worked out on. */
  netPaise?: number;
  target: { itemId: string; variantId: string | null } | { modifierId: string };
}

interface Line {
  materialId: string;
  qty: string;
}

/** One recipe: which materials, how much of each, what it costs and the margin left. */
export function RecipeDialog({
  target,
  orgId,
  materials,
  lines,
  onClose,
  onSaved,
}: {
  target: RecipeTarget | undefined;
  orgId: string;
  materials: Material[];
  /** The recipe as it is now. */
  lines: RecipeLine[];
  onClose: () => void;
  onSaved: () => void;
}) {
  return (
    <Dialog
      open={target !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {target ? (
        <RecipeBody
          key={target.title}
          target={target}
          orgId={orgId}
          materials={materials}
          initial={lines}
          onSaved={onSaved}
        />
      ) : null}
    </Dialog>
  );
}

function RecipeBody({
  target,
  orgId,
  materials,
  initial,
  onSaved,
}: {
  target: RecipeTarget;
  orgId: string;
  materials: Material[];
  initial: RecipeLine[];
  onSaved: () => void;
}) {
  const [lines, setLines] = useState<Line[]>(
    initial.length > 0
      ? initial.map((l) => ({ materialId: l.materialId, qty: String(l.qty) }))
      : [{ materialId: '', qty: '' }],
  );
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const costs = new Map(materials.map((m) => [m.id, m.costPaisePerUnit]));
  const parsed = lines
    .filter((l) => l.materialId && Number(l.qty) > 0)
    .map((l) => ({ materialId: l.materialId, qty: Number(l.qty) }));
  const cost = recipeCost(parsed, costs);
  const earns = target.netPaise ?? target.pricePaise;
  const m = margin(earns, cost);
  const isAddOn = 'modifierId' in target.target;

  const set = (i: number, patch: Partial<Line>) => {
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  };

  const save = () => {
    if (new Set(parsed.map((l) => l.materialId)).size !== parsed.length) {
      setError('Each material once, please.');
      return;
    }
    setBusy(true);
    saveRecipe(db, orgId, target.target, parsed).then(onSaved, () => {
      setBusy(false);
      setError('Couldn’t save. Check your connection.');
    });
  };

  return (
    <DialogContent
      title={`Recipe: ${target.title}`}
      description={
        isAddOn
          ? 'Used on top of the item’s own recipe whenever this add-on is chosen.'
          : 'What one of these uses. Stock is taken out when the bill syncs.'
      }
      size="lg"
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button variant="accent" busy={busy} onClick={save}>
            Save recipe
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-2">
        {materials.length === 0 ? (
          <p className="text-sm text-ink-2">Add materials first (Materials tab).</p>
        ) : null}
        {lines.map((line, i) => {
          const m = materials.find((mat) => mat.id === line.materialId);
          return (
            <div key={i} className="grid grid-cols-[1fr_8rem_auto] items-end gap-2">
              <Select
                label={`Material ${String(i + 1)}`}
                hideLabel={i > 0}
                value={line.materialId}
                options={[
                  { value: '', label: 'Pick…' },
                  ...materials
                    .filter((mat) => mat.isActive)
                    .map((mat) => ({ value: mat.id, label: mat.name })),
                ]}
                onChange={(e) => {
                  set(i, { materialId: e.target.value });
                }}
              />
              <Input
                label={m ? `Qty (${smallUnit(m.unit)})` : 'Qty'}
                hideLabel={i > 0}
                numeric
                inputMode="decimal"
                value={line.qty}
                onChange={(e) => {
                  set(i, { qty: e.target.value.replace(/[^\d.]/g, '') });
                }}
              />
              <Button
                variant="ghost"
                aria-label={`Remove material ${String(i + 1)}`}
                className="w-tap px-0"
                onClick={() => {
                  setLines(
                    lines.length === 1
                      ? [{ materialId: '', qty: '' }]
                      : lines.filter((_, j) => j !== i),
                  );
                }}
              >
                <Icon icon={X} size={16} />
              </Button>
            </div>
          );
        })}
        <Button
          size="sm"
          variant="secondary"
          className="self-start"
          onClick={() => {
            setLines([...lines, { materialId: '', qty: '' }]);
          }}
        >
          <Icon icon={Plus} size={16} />
          Another material
        </Button>
        <p className="num mt-2 border-t border-line pt-3">
          Costs <span className="font-semibold">{formatINR(cost, { decimals: 'always' })}</span>
          {!isAddOn && target.pricePaise > 0 ? (
            <span className="text-ink-2">
              {' '}
              of {formatINR(earns)}
              {target.netPaise !== undefined && target.netPaise !== target.pricePaise
                ? ' without GST'
                : ''}
              {m.foodCost === null ? '' : ` · food cost ${percent(m.foodCost)}`}
            </span>
          ) : null}
        </p>
      </div>
    </DialogContent>
  );
}
