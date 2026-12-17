import { recordProduction, type Material, type RecipeLine, type StockLevel } from '@repo/db';
import { planBatch } from '@repo/pos-core';
import {
  Button,
  cx,
  Dialog,
  DialogContent,
  formatINR,
  Input,
  Select,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from '@repo/ui';
import { useState } from 'react';
import { db } from '../lib/db.ts';
import { bigUnit, costLabel, formatQty, fromBig, toBig } from '../lib/units.ts';

/** A batch made in-house (cold brew, syrup): its inputs come out of stock, the batch goes in. */
export function ProductionDialog({
  open,
  outletId,
  outletName,
  materials,
  lines,
  stock,
  onClose,
  onDone,
  startWith,
}: {
  open: boolean;
  /** The preparation to start on (from the Preparation tab). */
  startWith?: string;
  outletId: string;
  outletName: string;
  materials: Material[];
  /** Every recipe line; the batch recipes are the ones with preparedId. */
  lines: RecipeLine[];
  stock: StockLevel[];
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      {open ? (
        <ProductionBody
          startWith={startWith}
          outletId={outletId}
          outletName={outletName}
          materials={materials}
          lines={lines}
          stock={stock}
          onDone={onDone}
        />
      ) : null}
    </Dialog>
  );
}

function ProductionBody({
  startWith,
  outletId,
  outletName,
  materials,
  lines,
  stock,
  onDone,
}: {
  outletId: string;
  outletName: string;
  materials: Material[];
  lines: RecipeLine[];
  stock: StockLevel[];
  onDone: (message: string) => void;
  startWith?: string | undefined;
}) {
  const made = materials.filter((m) => m.isActive && m.batchYield !== null);
  const [materialId, setMaterialId] = useState(
    made.find((m) => m.id === startWith)?.id ?? made[0]?.id ?? '',
  );
  const material = made.find((m) => m.id === materialId);
  const [qty, setQty] = useState(
    material?.batchYield != null ? String(toBig(material.batchYield, material.unit)) : '',
  );
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const recipe = lines.filter((l) => l.preparedId === materialId);
  const amount = material ? fromBig(Number(qty || '0'), material.unit) : 0;
  const costs = new Map(materials.map((m) => [m.id, m.costPaisePerUnit]));
  const plan = planBatch(recipe, material?.batchYield ?? 0, amount, costs);
  const byId = new Map(materials.map((m) => [m.id, m]));
  const inStock = (id: string) =>
    stock.find((s) => s.outletId === outletId && s.materialId === id)?.qty ?? 0;

  const save = () => {
    if (!material) return;
    if (recipe.length === 0) {
      setError(`Add the recipe for ${material.name} first (Preparation tab, Recipe).`);
      return;
    }
    if (!(amount > 0)) {
      setError('Enter how much was made.');
      return;
    }
    setBusy(true);
    recordProduction(db, {
      outletId,
      materialId: material.id,
      qty: amount,
      ...(note.trim() ? { note: note.trim() } : {}),
    }).then(
      () => {
        onDone(`${formatQty(amount, material.unit)} of ${material.name} made`);
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof Error ? e.message : 'Couldn’t save. Check your connection.');
      },
    );
  };

  return (
    <DialogContent
      title="Make a batch"
      description={`At ${outletName}. What it uses comes out of stock here, and the batch goes in.`}
      size="lg"
      footer={
        <>
          {error ? <p className="mr-auto text-sm text-danger">{error}</p> : null}
          <Button variant="accent" busy={busy} disabled={!material} onClick={save}>
            Record batch
          </Button>
        </>
      }
    >
      {made.length === 0 ? (
        <p className="text-ink-2">
          Nothing is made here yet. In Materials, add one (say, Cold brew) as Made here and give it
          a batch recipe.
        </p>
      ) : (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-[1fr_10rem]">
            <Select
              label="What was made"
              value={materialId}
              options={made.map((m) => ({ value: m.id, label: m.name }))}
              onChange={(e) => {
                const next = made.find((m) => m.id === e.target.value);
                setMaterialId(e.target.value);
                setQty(next?.batchYield != null ? String(toBig(next.batchYield, next.unit)) : '');
                setError(undefined);
              }}
            />
            <Input
              label={`How much (${material ? bigUnit(material.unit) : ''})`}
              numeric
              inputMode="decimal"
              value={qty}
              onChange={(e) => {
                setQty(e.target.value.replace(/[^\d.]/g, ''));
              }}
            />
          </div>
          {recipe.length === 0 ? (
            <p className="text-sm text-ink-2">
              {material?.name} has no batch recipe yet. The owner adds it in Materials.
            </p>
          ) : (
            <Table aria-label="What the batch uses">
              <THead>
                <Tr>
                  <Th>Uses</Th>
                  <Th numeric>Amount</Th>
                  <Th numeric>In stock here</Th>
                </Tr>
              </THead>
              <TBody>
                {plan.uses.map((u) => {
                  const m = byId.get(u.materialId);
                  if (!m) return null;
                  const have = inStock(u.materialId);
                  return (
                    <Tr key={u.materialId}>
                      <Td className="font-medium">{m.name}</Td>
                      <Td numeric>{formatQty(u.qty, m.unit)}</Td>
                      <Td numeric className={cx(have < u.qty ? 'text-danger' : 'text-ink-2')}>
                        {formatQty(have, m.unit)}
                      </Td>
                    </Tr>
                  );
                })}
              </TBody>
            </Table>
          )}
          {material && plan.costPaise > 0 ? (
            <p className="num">
              Costs <span className="font-semibold">{formatINR(plan.costPaise)}</span>
              <span className="text-ink-2"> · {costLabel(plan.unitCostPaise, material.unit)}</span>
            </p>
          ) : null}
          <Input
            label="Note (optional)"
            placeholder="e.g. Morning batch"
            maxLength={120}
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
        </div>
      )}
    </DialogContent>
  );
}
