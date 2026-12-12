// Imprint inside the POS (CLAUDE.md §6.6): stamps waiting at the counter, rewards redeemed by
// code, and the owner's set-up of the card and its NFC stamps. Stamps are decided through the
// loyalty-stamp function (the rules engine runs there); the rest are database functions.
import { Program, type ProgramInput } from '@repo/loyalty-core';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Db } from './client.ts';
import { FriendlyError } from './staff.ts';

export const WaitingStamp = z.object({
  id: z.string(),
  outletId: z.string(),
  outletName: z.string(),
  createdAt: z.string(),
  name: z.string(),
  phone: z.string(),
  stamps: z.number(),
  method: z.string(),
});
export type WaitingStamp = z.infer<typeof WaitingStamp>;

/** Whether this business runs a loyalty card (any member may ask). */
export async function loyaltyIsOn(db: Db, orgId: string): Promise<boolean> {
  const { data, error } = await db
    .from('loyalty_programs')
    .select('is_active')
    .eq('org_id', orgId)
    .maybeSingle();
  if (error) return false;
  return data?.is_active ?? false;
}

/** Stamps waiting for the counter at the outlets the signed-in person works at, newest first. */
export async function fetchStampQueue(db: Db, orgId: string): Promise<WaitingStamp[]> {
  const { data, error } = await db.rpc('loyalty_queue', { p_org: orgId });
  if (error) throw error;
  return z.array(WaitingStamp).parse(data);
}

/** Calls `onChange` when a stamp at this business is asked for or decided. */
export function watchStampQueue(db: Db, orgId: string, onChange: () => void): () => void {
  const channel = db
    .channel(`stamps:${orgId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'loyalty_stamps', filter: `org_id=eq.${orgId}` },
      onChange,
    )
    .subscribe();
  return () => {
    void db.removeChannel(channel);
  };
}

const Decided = z.object({
  status: z.string().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
  stampsAdded: z.number().optional(),
  rewards: z.array(z.string()).optional(),
});

/** Approve (the rules then decide how many stamps) or turn down a waiting stamp. */
export async function decideStamp(
  db: Db,
  stampId: string,
  approve: boolean,
): Promise<z.infer<typeof Decided>> {
  const invoked = await db.functions.invoke<unknown>('loyalty-stamp', {
    body: { action: 'decide', stampId, approve },
  });
  const error: unknown = invoked.error;
  let body: unknown = invoked.data;
  if (error instanceof FunctionsHttpError) {
    body = await (error.context as Response).json().catch(() => null);
  } else if (error) {
    throw new FriendlyError('Couldn’t reach the server. Check your connection and try again.');
  }
  const reply = Decided.parse(body ?? {});
  if (reply.error) throw new FriendlyError(reply.message ?? 'Couldn’t decide that stamp.');
  return reply;
}

export const Redeemed = z.object({
  id: z.string(),
  code: z.string(),
  title: z.string(),
  /** The menu item to put on the bill at ₹0, when the owner picked one. */
  reward: z.object({ kind: z.string(), itemId: z.string().optional() }).loose(),
  customer: z.string().nullable(),
});
export type Redeemed = z.infer<typeof Redeemed>;

/** A customer's reward code, used once. */
export async function redeemReward(
  db: Db,
  r: { orgId: string; outletId: string; code: string },
): Promise<Redeemed> {
  const { data, error } = await db.rpc('loyalty_redeem', {
    p_org: r.orgId,
    p_outlet: r.outletId,
    p_code: r.code,
  });
  if (error) throw new FriendlyError(error.message);
  return Redeemed.parse(data);
}

/** The free line came off a bill that wasn't paid: the code works again. */
export async function unredeemReward(db: Db, rewardId: string, outletId: string): Promise<void> {
  const { error } = await db.rpc('loyalty_unredeem', { p_reward: rewardId, p_outlet: outletId });
  if (error) throw new FriendlyError(error.message);
}

export const RewardLog = z.object({
  earned: z.number(),
  used: z.number(),
  waiting: z.number(),
  expired: z.number(),
  rows: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      status: z.enum(['available', 'redeemed', 'expired']),
      customer: z.string(),
      phone: z.string(),
      outlet: z.string().nullable(),
      unlockedAt: z.string(),
      expiresAt: z.string().nullable(),
      redeemedAt: z.string().nullable(),
      redeemedBy: z.string().nullable(),
      billNumber: z.string().nullable(),
    }),
  ),
});
export type RewardLog = z.infer<typeof RewardLog>;

/** Rewards earned in the dates (IST), newest first, and what became of each. */
export async function fetchRewardLog(
  db: Db,
  p: { orgId: string; from: string; to: string },
): Promise<RewardLog> {
  const { data, error } = await db.rpc('loyalty_reward_log', {
    p_org: p.orgId,
    p_from: p.from,
    p_to: p.to,
  });
  if (error) throw error;
  return RewardLog.parse(data);
}

// ---------------------------------------------------------------------------------------------
// The owner's set-up
// ---------------------------------------------------------------------------------------------

export type StampMode = 'bill_match' | 'staff_approval';

export interface StampPoint {
  id: string;
  outletId: string;
  kind: 'nfc_basic' | 'qr_static';
  label: string;
  token: string;
  tagPassword: string | null;
  /** Learnt on its first tap. */
  tagUid: string | null;
  lastCounter: number | null;
  isActive: boolean;
}

export interface LoyaltySetup {
  /** The card's address: /c/<slug>. */
  slug: string;
  program: Program | null;
  stampMode: StampMode;
  billMatchMinutes: number;
  isActive: boolean;
  points: StampPoint[];
  /** Outlets that set their own stamps for the reward (outlet id → stamps). */
  outletStamps: Record<string, number>;
}

export async function fetchLoyaltySetup(db: Db, orgId: string): Promise<LoyaltySetup> {
  const [org, program, points, outletStamps] = await Promise.all([
    db.from('orgs').select('slug').eq('id', orgId).single(),
    db
      .from('loyalty_programs')
      .select('rules, stamp_mode, bill_match_minutes, is_active')
      .eq('org_id', orgId)
      .maybeSingle(),
    db
      .from('loyalty_stamp_points')
      .select('id, outlet_id, kind, label, token, tag_password, tag_uid, last_counter, is_active')
      .eq('org_id', orgId)
      .order('created_at')
      .limit(200),
    db
      .from('loyalty_outlet_settings')
      .select('outlet_id, stamps_needed')
      .eq('org_id', orgId)
      .limit(500),
  ]);
  if (org.error) throw org.error;
  if (program.error) throw program.error;
  if (points.error) throw points.error;
  if (outletStamps.error) throw outletStamps.error;
  const rules = program.data ? Program.safeParse(program.data.rules) : null;
  return {
    slug: org.data.slug,
    program: rules?.success ? rules.data : null,
    stampMode: program.data?.stamp_mode === 'staff_approval' ? 'staff_approval' : 'bill_match',
    billMatchMinutes: program.data?.bill_match_minutes ?? 5,
    outletStamps: Object.fromEntries(
      outletStamps.data.map((s) => [s.outlet_id, s.stamps_needed] as const),
    ),
    isActive: program.data?.is_active ?? false,
    points: points.data.map((p) => ({
      id: p.id,
      outletId: p.outlet_id,
      kind: p.kind === 'qr_static' ? 'qr_static' : 'nfc_basic',
      label: p.label,
      token: p.token,
      tagPassword: p.tag_password,
      tagUid: p.tag_uid,
      lastCounter: p.last_counter,
      isActive: p.is_active,
    })),
  };
}

export async function saveLoyaltyProgram(
  db: Db,
  p: { orgId: string; program: ProgramInput; stampMode: StampMode; billMatchMinutes: number },
): Promise<void> {
  const rules = Program.parse(p.program);
  const { error } = await db.rpc('loyalty_save_program', {
    p_org: p.orgId,
    p_rules: rules,
    p_stamp_mode: p.stampMode,
    p_bill_match_minutes: p.billMatchMinutes,
  });
  if (error) throw new FriendlyError(error.message);
}

/** An outlet's own stamps for the reward; null goes back to the business's number. */
export async function setOutletStamps(
  db: Db,
  outletId: string,
  stamps: number | null,
): Promise<void> {
  const { error } = await db.rpc('loyalty_set_outlet_stamps', {
    p_outlet: outletId,
    // Left out = back to the business's number.
    ...(stamps === null ? {} : { p_stamps: stamps }),
  });
  if (error) throw new FriendlyError(error.message);
}

export const OrderStamp = z
  .object({
    needed: z.number().nullable(),
    stamp: z
      .object({ name: z.string(), stamps: z.number(), reward: z.string().nullable() })
      .nullable(),
  })
  .nullable();
export type OrderStamp = z.infer<typeof OrderStamp>;

/**
 * For the paid screen: null when this outlet has no card or no working stamp to tap; otherwise
 * whether the bill's customer has been stamped yet.
 */
export async function fetchOrderStamp(
  db: Db,
  orderId: string,
  outletId: string,
): Promise<OrderStamp> {
  const { data, error } = await db.rpc('loyalty_order_stamp', {
    p_order: orderId,
    p_outlet: outletId,
  });
  if (error) throw error;
  return OrderStamp.parse(data);
}

export async function addStampPoint(
  db: Db,
  p: { outletId: string; kind: StampPoint['kind']; label: string },
): Promise<void> {
  const { error } = await db.rpc('loyalty_add_stamp_point', {
    p_outlet: p.outletId,
    p_kind: p.kind,
    p_label: p.label,
  });
  if (error) throw new FriendlyError(error.message);
}

export async function setStampPointActive(db: Db, pointId: string, active: boolean): Promise<void> {
  const { error } = await db.rpc('loyalty_set_stamp_point_active', {
    p_point: pointId,
    p_active: active,
  });
  if (error) throw new FriendlyError(error.message);
}
