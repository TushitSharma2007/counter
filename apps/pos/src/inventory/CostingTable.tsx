import type { Material, Menu, RecipeLine } from '@repo/db';
import {
  FOOD_COST_WARN,
  margin,
  percent,
  priceWithoutGst,
  recipeCost,
  usedLines,
  type TaxSetting,
} from '@repo/pos-core';
import { cx, formatINR, Segmented, StatusPill, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { useState } from 'react';
import { formatQty } from '../lib/units.ts';
import type { RecipeTarget } from './RecipeDialog.tsx';

type Show = 'all' | 'missing' | 'costly';

interface Row extends RecipeTarget {
  key: string;
  /** An item's all-sizes recipe: no price of its own. */
  shared: boolean;
  uses: string;
  inherited: boolean;
  hasRecipe: boolean;
  costPaise: number;
  netPaise: number;
  foodCost: number | null;
  profitPaise: number;
  tooHigh: boolean;
}

/**
 * Every item and size with what it costs to make, what it earns without GST, and its food cost.
 * Too-costly ones and ones with no recipe can be picked out.
 */
export function CostingTable({
  menu,
  lines,
  materials,
  tax,
  isOwner,
  onEdit,
}: {
  menu: Menu | undefined;
  lines: RecipeLine[];
  materials: Material[];
  tax: TaxSetting;
  isOwner: boolean;
  onEdit: (target: RecipeTarget) => void;
}) {
  const [show, setShow] = useState<Show>('all');
  const costs = new Map(materials.map((m) => [m.id, m.costPaisePerUnit]));
  const byId = new Map(materials.map((m) => [m.id, m]));

  const rows: Row[] = (menu?.items ?? [])
    .filter((item) => item.isActive)
    .flatMap((item) => {
      // With sizes: the shared recipe (used by any size without its own), then each size.
      const targets: (RecipeTarget & { target: { itemId: string; variantId: string | null } })[] = [
        {
          title: item.variants.length > 0 ? `${item.name} (all sizes)` : item.name,
          pricePaise: item.variants.length > 0 ? 0 : item.basePricePaise,
          target: { itemId: item.id, variantId: null },
        },
        ...item.variants.map((v) => ({
          title: `${item.name} (${v.name})`,
          pricePaise: v.basePricePaise,
          target: { itemId: item.id, variantId: v.id },
        })),
      ];
      return targets.map((t) => {
        const used = usedLines(lines, t.target);
        const costPaise = recipeCost(used.lines, costs);
        const netPaise = priceWithoutGst(t.pricePaise, item.taxRateBp, tax);
        const m = margin(netPaise, costPaise);
        const hasRecipe = used.lines.length > 0;
        const shared =
          item.variants.length > 0 && 'variantId' in t.target && t.target.variantId === null;
        return {
          shared,
          ...t,
          key: `${item.id}-${'variantId' in t.target ? (t.target.variantId ?? 'base') : ''}`,
          uses: used.lines
            .map((l) => {
              const mat = byId.get(l.materialId);
              return mat ? `${mat.name} ${formatQty(l.qty, mat.unit)}` : '';
            })
            .filter(Boolean)
            .join(', '),
          inherited: used.inherited,
          hasRecipe,
          costPaise,
          netPaise,
          foodCost: m.foodCost,
          profitPaise: m.profitPaise,
          tooHigh: !shared && hasRecipe && m.tooHigh,
        };
      });
    });

  const missing = rows.filter((r) => !r.hasRecipe && !r.shared).length;
  const costly = rows.filter((r) => r.tooHigh).length;
  const shown = rows.filter((r) =>
    show === 'missing' ? !r.hasRecipe && !r.shared : show === 'costly' ? r.tooHigh : true,
  );
  const groups = Object.values(menu?.modifierGroups ?? {});

  return (
    <div className="flex flex-col gap-4">
      <p className="text-ink-2">
        What each item uses and costs to make. Prices are shown without GST
        {tax.gstScheme !== 'regular' ? ' (with no GST charged, the whole price)' : ''}, since GST
        isn&rsquo;t the café&rsquo;s money. Cafés aim for a food cost of 25–35%.
        {isOwner ? ' Tap an item to change its recipe.' : ' Only the owner can change recipes.'}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <Segmented
          label="Show"
          value={show}
          onChange={setShow}
          options={[
            { value: 'all', label: 'All' },
            { value: 'missing', label: `No recipe ${String(missing)}` },
            { value: 'costly', label: `Over ${percent(FOOD_COST_WARN)} ${String(costly)}` },
          ]}
          className="w-full max-w-md"
        />
      </div>
      <Table aria-label="Recipes">
        <THead>
          <Tr>
            <Th>Item</Th>
            <Th>Uses</Th>
            <Th numeric>Cost</Th>
            <Th numeric>Price without GST</Th>
            <Th numeric>Profit</Th>
            <Th numeric>Food cost</Th>
          </Tr>
        </THead>
        <TBody>
          {shown.map((r) => (
            <Tr key={r.key}>
              <Td>
                <button
                  type="button"
                  disabled={!isOwner}
                  onClick={() => {
                    onEdit(r);
                  }}
                  className="min-h-11 text-left font-medium underline-offset-4 enabled:hover:underline"
                >
                  {r.title}
                </button>
              </Td>
              <Td className="text-sm text-ink-2">
                {r.hasRecipe ? (
                  r.uses
                ) : (
                  <span className="text-ink-3">
                    {r.shared ? 'None; each size has its own or none' : 'No recipe'}
                  </span>
                )}
                {r.inherited ? ' (as all sizes)' : ''}
              </Td>
              <Td numeric>{r.hasRecipe ? formatINR(r.costPaise, { decimals: 'always' }) : '–'}</Td>
              <Td numeric>{r.shared ? '–' : formatINR(r.netPaise, { decimals: 'always' })}</Td>
              <Td
                numeric
                className={cx(r.hasRecipe && !r.shared && r.profitPaise < 0 && 'text-danger')}
              >
                {r.hasRecipe && !r.shared ? formatINR(r.profitPaise, { decimals: 'always' }) : '–'}
              </Td>
              <Td numeric>
                {r.hasRecipe && !r.shared && r.foodCost !== null ? (
                  <span
                    className={cx('inline-flex items-center gap-2', r.tooHigh && 'text-danger')}
                  >
                    {r.tooHigh ? (
                      <StatusPill tone="danger" className="!h-6">
                        High
                      </StatusPill>
                    ) : null}
                    {percent(r.foodCost)}
                  </span>
                ) : (
                  '–'
                )}
              </Td>
            </Tr>
          ))}
        </TBody>
      </Table>
      {shown.length === 0 ? (
        <p className="py-4 text-ink-2">
          {show === 'missing'
            ? 'Every item has a recipe.'
            : show === 'costly'
              ? `Nothing costs more than ${percent(FOOD_COST_WARN)} of its price to make.`
              : 'No items on the menu yet.'}
        </p>
      ) : null}
      {groups.length > 0 ? (
        <section aria-label="Add-on recipes" className="flex flex-col gap-2">
          <h2 className="font-semibold">Add-ons</h2>
          <p className="text-sm text-ink-2">
            Used on top of the item&rsquo;s recipe whenever chosen.
          </p>
          <ul className="flex flex-wrap gap-2">
            {groups.flatMap((g) =>
              g.options.map((o) => {
                const own = usedLines(lines, { modifierId: o.id }).lines;
                return (
                  <li key={o.id}>
                    <button
                      type="button"
                      disabled={!isOwner}
                      onClick={() => {
                        onEdit({
                          title: o.name,
                          pricePaise: o.pricePaise,
                          target: { modifierId: o.id },
                        });
                      }}
                      className="h-11 rounded-md border border-line-strong bg-surface px-3 text-sm enabled:active:bg-sunken"
                    >
                      {o.name}
                      <span className="ml-2 text-ink-2">
                        {own.length > 0
                          ? `costs ${formatINR(recipeCost(own, costs), { decimals: 'always' })}`
                          : 'No recipe'}
                      </span>
                    </button>
                  </li>
                );
              }),
            )}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
