// SOPs (docs/PARITY_PLAN.md §5): written steps for making a menu item or a batch made in-house.
// The owner writes them with the recipe; counters and the kitchen read them.
import { z } from 'zod';
import type { Db } from './client.ts';
import type { DeviceAuth } from './live.ts';

export interface Sop {
  itemId: string | null;
  /** A material made here: how to make a batch. */
  materialId: string | null;
  name: string;
  steps: string;
  updatedAt: string;
}

const SopSchema = z.object({
  itemId: z.string().nullable(),
  materialId: z.string().nullable(),
  name: z.string(),
  steps: z.string(),
  updatedAt: z.string(),
});

export type SopTarget = { itemId: string } | { materialId: string };

/** Every SOP of the business (back office). */
export async function listSops(db: Db, orgId: string): Promise<Omit<Sop, 'name'>[]> {
  const { data, error } = await db
    .from('sops')
    .select('item_id, material_id, steps, updated_at')
    .eq('org_id', orgId)
    .limit(2_000);
  if (error) throw error;
  return data.map((s) => ({
    itemId: s.item_id,
    materialId: s.material_id,
    steps: s.steps,
    updatedAt: s.updated_at,
  }));
}

/** Writes (or, with blank steps, removes) the SOP of an item or a material made here. */
export async function saveSop(
  db: Db,
  orgId: string,
  target: SopTarget,
  steps: string,
): Promise<void> {
  const text = steps.trim().slice(0, 4_000);
  const column = 'itemId' in target ? 'item_id' : 'material_id';
  const id = 'itemId' in target ? target.itemId : target.materialId;
  const { data: existing, error: findError } = await db
    .from('sops')
    .select('id')
    .eq('org_id', orgId)
    .eq(column, id)
    .maybeSingle();
  if (findError) throw findError;
  if (!text) {
    if (!existing) return;
    const { error } = await db.from('sops').delete().eq('id', existing.id);
    if (error) throw error;
    return;
  }
  const { error } = existing
    ? await db.from('sops').update({ steps: text }).eq('id', existing.id)
    : await db
        .from('sops')
        .insert(
          'itemId' in target
            ? { org_id: orgId, steps: text, item_id: target.itemId }
            : { org_id: orgId, steps: text, material_id: target.materialId },
        );
  if (error) throw error;
}

/** The SOPs a counter or kitchen screen at this outlet shows. */
export async function fetchOutletSops(
  db: Db,
  outletId: string,
  device?: DeviceAuth,
): Promise<Sop[]> {
  const { data, error } = await db.rpc('outlet_sops', {
    p_outlet: outletId,
    ...(device
      ? { p_device: device.deviceId, ...(device.secret ? { p_secret: device.secret } : {}) }
      : {}),
  });
  if (error) throw error;
  return z.array(SopSchema).parse(data);
}
