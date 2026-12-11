// Zomato and Swiggy per outlet: whether they're on, what they keep, their prices, and what they paid.
import { CHANNELS, type PlatformPrices } from '@repo/pos-core';
import { z } from 'zod';
import type { Db } from './client.ts';

export interface PlatformSettings extends PlatformPrices {
  isOn: boolean;
  /** Everything they take off an order, in basis points. Null until the owner knows it. */
  keepBp: number | null;
}

const ChannelSchema = z.enum(['zomato', 'swiggy']);
const Prices = z.record(z.string(), z.number().int().nonnegative()).catch({});

async function rows(db: Db, outletId: string): Promise<PlatformSettings[]> {
  const { data, error } = await db
    .from('outlet_platforms')
    .select('platform, is_on, keep_bp, markup_bp, prices')
    .eq('outlet_id', outletId);
  if (error) throw error;
  return data.map((r) => ({
    platform: ChannelSchema.parse(r.platform),
    isOn: r.is_on,
    keepBp: r.keep_bp,
    markupBp: r.markup_bp,
    prices: Prices.parse(r.prices),
  }));
}

/** Both platforms at an outlet, as the owner set them (off until then). */
export async function fetchPlatformSettings(db: Db, outletId: string): Promise<PlatformSettings[]> {
  const found = await rows(db, outletId);
  return CHANNELS.map(
    (platform) =>
      found.find((f) => f.platform === platform) ?? {
        platform,
        isOn: false,
        keepBp: null,
        markupBp: 0,
        prices: {},
      },
  );
}

/** What billing needs: the platforms that are on, and their prices. */
export async function listPlatformPrices(db: Db, outletId: string): Promise<PlatformPrices[]> {
  const found = await rows(db, outletId);
  return CHANNELS.flatMap((platform) => {
    const p = found.find((f) => f.platform === platform && f.isOn);
    return p ? [{ platform, markupBp: p.markupBp, prices: p.prices }] : [];
  });
}

export async function savePlatformSettings(
  db: Db,
  at: { orgId: string; outletId: string },
  s: PlatformSettings,
): Promise<void> {
  const { error } = await db.from('outlet_platforms').upsert(
    {
      org_id: at.orgId,
      outlet_id: at.outletId,
      platform: s.platform,
      is_on: s.isOn,
      keep_bp: s.keepBp,
      markup_bp: s.markupBp,
      prices: s.prices,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'outlet_id,platform' },
  );
  if (error) throw error;
}

const Totals = { orders: z.number(), salesPaise: z.number(), noRate: z.number() };
const PlatformReport = z.object({
  /** Orders in the days asked for. */
  platforms: z.array(
    z.object({
      platform: ChannelSchema,
      ...Totals,
      discountPaise: z.number(),
      feePaise: z.number(),
    }),
  ),
  /** Payouts that touch those days, each against its own orders. Newest first. */
  payouts: z.array(
    z.object({
      id: z.string(),
      platform: ChannelSchema,
      outletId: z.string(),
      outlet: z.string(),
      from: z.string(),
      to: z.string(),
      receivedPaise: z.number(),
      reference: z.string().nullable(),
      note: z.string().nullable(),
      ...Totals,
      expectedPaise: z.number(),
    }),
  ),
  /** Orders no payout covers yet, per outlet. */
  waiting: z.array(
    z.object({
      platform: ChannelSchema,
      outletId: z.string(),
      outlet: z.string(),
      ...Totals,
      expectedPaise: z.number(),
      since: z.string(),
    }),
  ),
});
export type PlatformReport = z.infer<typeof PlatformReport>;
export type PlatformPayout = PlatformReport['payouts'][number];

export async function fetchPlatformReport(
  db: Db,
  f: { orgId: string; from: string; to: string; outletId?: string },
): Promise<PlatformReport> {
  const { data, error } = await db.rpc('platform_report', {
    p_org: f.orgId,
    p_from: f.from,
    p_to: f.to,
    ...(f.outletId ? { p_outlet: f.outletId } : {}),
  });
  if (error) throw error;
  return PlatformReport.parse(data);
}

export const PayoutInput = z
  .object({
    orgId: z.uuid(),
    outletId: z.uuid(),
    platform: ChannelSchema,
    from: z.iso.date(),
    to: z.iso.date(),
    receivedPaise: z.number().int().nonnegative(),
    reference: z.string().trim().max(60).optional(),
  })
  .refine((p) => p.to >= p.from, 'The last day is before the first');
export type PayoutInput = z.infer<typeof PayoutInput>;

export async function addPlatformPayout(db: Db, input: PayoutInput): Promise<void> {
  const p = PayoutInput.parse(input);
  const { error } = await db.from('platform_payouts').insert({
    org_id: p.orgId,
    outlet_id: p.outletId,
    platform: p.platform,
    from_date: p.from,
    to_date: p.to,
    received_paise: p.receivedPaise,
    reference: p.reference === '' ? null : (p.reference ?? null),
  });
  if (error) throw error;
}

export async function removePlatformPayout(db: Db, id: string): Promise<void> {
  const { error } = await db.from('platform_payouts').delete().eq('id', id);
  if (error) throw error;
}
