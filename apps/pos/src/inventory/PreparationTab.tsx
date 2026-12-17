import type { Material, Movement, RecipeLine, StockLevel } from '@repo/db';
import { Button, Icon, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { BookOpen, CookingPot, Plus } from 'lucide-react';
import { ago } from '../lib/time.ts';
import { costLabel, formatQty } from '../lib/units.ts';

/**
 * Preparation: what the store (or an outlet) makes itself, such as cold brew, syrups and sauces.
 * Each one is a material marked "made here" with a batch recipe of bought materials; making a
 * batch takes those out of stock and puts the made one in.
 */
export function PreparationTab({
  outletId,
  materials,
  lines,
  stock,
  movements,
  canEdit,
  onNew,
  onMake,
  onRecipe,
}: {
  outletId: string;
  materials: Material[];
  lines: RecipeLine[];
  stock: StockLevel[];
  movements: Movement[];
  /** Owners write recipes; everyone here can make a batch. */
  canEdit: boolean;
  onNew: () => void;
  onMake: (materialId: string) => void;
  onRecipe: (material: Material) => void;
}) {
  const made = materials.filter((m) => m.isActive && m.batchYield !== null);
  const nameOf = (id: string) => materials.find((m) => m.id === id);
  const recent = movements.filter((m) => m.kind === 'production_in').slice(0, 15);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-ink-muted">
          Things made here, such as cold brew, syrups or sauces. Write each one’s recipe once (what
          one batch uses and how much it makes), then press <b>Make a batch</b> whenever staff
          prepare it: the ingredients come out of stock and the made one goes in, at its true cost.
        </p>
        {canEdit ? (
          <Button size="md" variant="accent" onClick={onNew}>
            <Icon icon={Plus} size={18} />
            New preparation
          </Button>
        ) : null}
      </div>

      {made.length === 0 ? (
        <p className="rounded-md border border-dashed border-line px-4 py-8 text-center text-sm text-ink-muted">
          Nothing is made here yet.{' '}
          {canEdit
            ? 'Press New preparation to add the first one, e.g. Cold brew.'
            : 'Ask the owner to add the first one.'}
        </p>
      ) : (
        <Table>
          <THead>
            <Tr>
              <Th>Preparation</Th>
              <Th>One batch uses</Th>
              <Th className="text-right">One batch makes</Th>
              <Th className="text-right">Cost</Th>
              <Th className="text-right">In stock here</Th>
              <Th />
            </Tr>
          </THead>
          <TBody>
            {made.map((m) => {
              const recipe = lines.filter((l) => l.preparedId === m.id);
              const have = stock.find((s) => s.outletId === outletId && s.materialId === m.id);
              return (
                <Tr key={m.id}>
                  <Td className="font-medium text-ink">{m.name}</Td>
                  <Td className="max-w-sm text-sm text-ink-muted">
                    {recipe.length === 0
                      ? 'No recipe yet'
                      : recipe
                          .map((l) => {
                            const used = nameOf(l.materialId);
                            return used
                              ? `${used.name} ${formatQty(l.qty, used.unit)}`
                              : 'Unknown material';
                          })
                          .join(', ')}
                  </Td>
                  <Td className="text-right tabular-nums">
                    {formatQty(m.batchYield ?? 0, m.unit)}
                  </Td>
                  <Td className="text-right tabular-nums">
                    {costLabel(m.costPaisePerUnit, m.unit)}
                  </Td>
                  <Td className="text-right tabular-nums">{formatQty(have?.qty ?? 0, m.unit)}</Td>
                  <Td>
                    <div className="flex justify-end gap-2">
                      {canEdit ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            onRecipe(m);
                          }}
                        >
                          <Icon icon={BookOpen} size={16} />
                          Recipe &amp; steps
                        </Button>
                      ) : null}
                      <Button
                        size="sm"
                        disabled={recipe.length === 0}
                        onClick={() => {
                          onMake(m.id);
                        }}
                      >
                        <Icon icon={CookingPot} size={16} />
                        Make a batch
                      </Button>
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}

      {recent.length > 0 ? (
        <section className="flex flex-col gap-2">
          <h2 className="font-display text-lg font-semibold">Recent batches</h2>
          <ul className="divide-y divide-line">
            {recent.map((r) => (
              <li key={r.id} className="flex items-baseline justify-between gap-3 py-2 text-sm">
                <span className="text-ink">
                  {r.materialName}{' '}
                  <span className="tabular-nums text-ink-muted">+{formatQty(r.qty, r.unit)}</span>
                </span>
                <span className="text-ink-muted">{ago(r.createdAt)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
