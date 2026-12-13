// Imprint stamping (LOYALTY_SPEC §3, §5). Actions:
//   tap     (public)    a tag or QR was opened: check it and open a single-use intent
//   pair    (public)    a counter screen typed its pairing code: give it the QR secret, once
//   claim   (customer)  the signed-in customer claims it: stamp now, wait for the counter, or refuse
//   suggest (customer)  first tap: the masked number on the newest bill there ("Is this you?")
//   take    (customer)  "Yes, that's me": their profile comes from that bill, then claim
//   decide  (staff)     someone at the counter approves or rejects a waiting stamp
// The database does the checking and writing in transactions; the rules engine runs here.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  decideClaim,
  parseBasicTap,
  readQr,
  verifyQr,
  type CardState,
  type StampMethod,
  type StampMode,
} from '../../../packages/loyalty-core/src/index.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const noSession = { persistSession: false, autoRefreshToken: false };
const admin = createClient(url, serviceKey, { auth: noSession });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

/** Words for the customer; never a raw code (LOYALTY_SPEC §6). */
const MESSAGES: Record<string, string> = {
  unknown_stamp: 'This stamp isn’t active. Ask at the counter.',
  not_a_tap: 'This stamp needs setting up. Ask at the counter.',
  wrong_tag: 'This stamp isn’t recognised. Ask at the counter.',
  already_used: 'This stamp was already collected. Tap the stamp at the counter for your next one.',
  unknown_intent: 'That link has expired. Tap the stamp at the counter again.',
  expired: 'That tap has expired. Tap the stamp at the counter again.',
  phone_taken: 'Another card here already uses this phone number. Ask at the counter.',
  needs_profile: 'Tell us your name and number first.',
  has_profile: 'You already have a card here.',
  changed: 'Another bill came in just now. Check the number again.',
  needs_name: 'Tell us your name first.',
  not_a_code: 'This code isn’t recognised. Scan the QR at the counter again.',
  qr_expired: 'That code has changed. Scan the QR at the counter again.',
  bad_code: 'That code is wrong or has expired. Make a new one in the loyalty settings.',
};

interface Context {
  stamp: { id: string; outlet_id: string; method: StampMethod; status: string };
  slug: string;
  program: unknown;
  stampMode: StampMode | null;
  billMatchMinutes: number;
  stampsNeeded: number | null;
  card: {
    id: string;
    version: number;
    stamps: number;
    points: number;
    lifetimeStamps: number;
    welcomeGiven: boolean;
    lastStampAt: string | null;
    lastStampAtByOutlet: Record<string, string>;
    stampsToday: number;
  };
  matchedOrderId: string | null;
}

function cardState(c: Context['card']): CardState {
  return {
    stamps: c.stamps,
    points: c.points,
    lifetimeStamps: c.lifetimeStamps,
    ...(c.lastStampAt ? { lastStampAt: c.lastStampAt } : {}),
    lastStampAtByOutlet: c.lastStampAtByOutlet,
    stampsToday: c.stampsToday,
    welcomeGiven: c.welcomeGiven,
  };
}

/**
 * Run the rules on a pending stamp and write the outcome. Retries when another stamp changed
 * the card in between (the database refuses a stale version).
 */
async function settle(
  db: SupabaseClient,
  stampId: string,
  first: Context,
  staff: { membershipId: string | null } | null,
): Promise<Record<string, unknown>> {
  let ctx = first;
  for (let attempt = 0; attempt < 3; attempt++) {
    const decision = decideClaim({
      program: ctx.program,
      stampMode: ctx.stampMode ?? 'staff_approval',
      method: ctx.stamp.method,
      card: cardState(ctx.card),
      outletId: ctx.stamp.outlet_id,
      at: new Date().toISOString(),
      matchedOrderId: ctx.matchedOrderId,
      billMatchMinutes: ctx.billMatchMinutes,
      stampsNeeded: ctx.stampsNeeded,
      approvedByStaff: staff !== null,
    });
    const outletId = ctx.stamp.outlet_id;
    if (decision.kind === 'pending')
      return { status: 'pending', slug: ctx.slug, stampId, outletId };

    const { data, error } = await db.rpc('loyalty_apply', {
      p:
        decision.kind === 'reject'
          ? {
              stampId,
              status: 'rejected',
              reason: decision.reason,
              decidedBy: staff?.membershipId ?? null,
            }
          : {
              stampId,
              version: ctx.card.version,
              status: 'approved',
              count: decision.count,
              reason: decision.reason,
              posOrderId: decision.posOrderId,
              decidedBy: staff?.membershipId ?? null,
              next: decision.next,
              rewards: decision.rewards,
            },
    });
    if (error?.code === '40001') {
      const again = await db.rpc('loyalty_stamp_context', { p_stamp: stampId });
      if (again.error) throw again.error;
      ctx = again.data as Context;
      continue;
    }
    if (error) throw error;
    const applied = data as { status: string; stamps?: number };
    if (decision.kind === 'reject') {
      return {
        status: 'rejected',
        slug: ctx.slug,
        outletId,
        message: decision.reason,
        ...(decision.retryAt ? { retryAt: decision.retryAt } : {}),
      };
    }
    return {
      status: applied.status,
      slug: ctx.slug,
      outletId,
      stampsAdded: decision.count,
      stamps: applied.stamps,
      rewards: decision.rewards.map((r) => r.title),
    };
  }
  throw new Error('Card kept changing');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const action = body?.action;

  try {
    const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? '';
    const ua = req.headers.get('user-agent') ?? '';

    if (action === 'pair') {
      const code = typeof body?.code === 'string' ? body.code.slice(0, 20) : '';
      const { data, error } = await admin.rpc('loyalty_pair_display', { p: { code } });
      if (error) throw error;
      const paired = data as { error?: string };
      if (paired.error)
        return reply({ error: paired.error, message: MESSAGES[paired.error] ?? 'Try again.' });
      return reply(paired);
    }

    // A scanned rotating QR: genuine (signed with that screen's secret) and current.
    if (action === 'tap' && typeof body?.q === 'string') {
      const token = body.q.slice(0, 100);
      const read = readQr(token);
      const secret = read
        ? ((await admin.rpc('loyalty_display_secret', { p_point: read.pointId })).data as
            string | null)
        : null;
      const check = secret ? await verifyQr(secret, token, Date.now()) : null;
      if (!check?.ok) {
        const code = check?.code === 'expired' ? 'qr_expired' : 'not_a_code';
        return reply({ error: code, message: MESSAGES[code] });
      }
      const { data, error } = await admin.rpc('loyalty_open_qr_intent', {
        p: { pointId: check.pointId, step: check.step, ip, ua },
      });
      if (error) throw error;
      const result = data as { error?: string; intentId?: string; slug?: string };
      if (result.error)
        return reply({ error: result.error, message: MESSAGES[result.error] ?? 'Try again.' });
      return reply(result);
    }

    if (action === 'tap') {
      const token = typeof body?.token === 'string' ? body.token : '';
      const tap = parseBasicTap(typeof body?.m === 'string' ? body.m : null);
      const { data, error } = await admin.rpc('loyalty_open_intent', {
        p: {
          token,
          uid: tap?.uid ?? null,
          counter: tap?.counter ?? null,
          ip,
          ua,
        },
      });
      if (error) throw error;
      const result = data as { error?: string; intentId?: string; slug?: string };
      if (result.error)
        return reply({ error: result.error, message: MESSAGES[result.error] ?? 'Try again.' });
      return reply(result);
    }

    // Claim and decide act for a signed-in person.
    const asCaller = createClient(url, anonKey, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
      auth: noSession,
    });
    const { data: who } = await asCaller.auth.getUser();
    if (!who.user) return reply({ error: 'signed_out', message: 'Sign in first.' }, 401);

    if (action === 'suggest') {
      const { data, error } = await admin.rpc('loyalty_suggest', {
        p: { intentId: body?.intentId },
      });
      if (error) throw error;
      return reply(data);
    }

    if (action === 'take') {
      const { data, error } = await admin.rpc('loyalty_take_suggestion', {
        p: {
          intentId: body?.intentId,
          customerId: who.user.id,
          hint: typeof body?.hint === 'string' ? body.hint : '',
          name: typeof body?.name === 'string' ? body.name.slice(0, 80) : null,
        },
      });
      if (error) throw error;
      const taken = data as { error?: string };
      if (taken.error)
        return reply({ error: taken.error, message: MESSAGES[taken.error] ?? 'Try again.' });
      // Their profile is in: claim as usual (the same bill matches).
    }

    if (action === 'claim' || action === 'take') {
      const { data, error } = await admin.rpc('loyalty_begin_claim', {
        p: { intentId: body?.intentId, customerId: who.user.id },
      });
      if (error) throw error;
      const begun = data as {
        error?: string;
        repeat?: boolean;
        slug?: string;
        stamp?: { id: string; status: string; reason: string | null; outlet_id: string };
      } & Partial<Context>;
      if (begun.error)
        return reply({ error: begun.error, message: MESSAGES[begun.error] ?? 'Try again.' });
      // A refresh, a back button or a second tap while waiting: the same stamp, never another.
      if (begun.repeat) {
        return reply({
          status: begun.stamp?.status ?? 'pending',
          slug: begun.slug,
          stampId: begun.stamp?.id,
          outletId: begun.stamp?.outlet_id,
          repeat: true,
          ...(begun.stamp?.status === 'rejected' ? { message: begun.stamp.reason } : {}),
        });
      }
      const ctx = begun as Context;
      return reply(await settle(admin, ctx.stamp.id, ctx, null));
    }

    if (action === 'decide') {
      const stampId = typeof body?.stampId === 'string' ? body.stampId : '';
      const { data: membershipId, error: notStaff } = await asCaller.rpc(
        'loyalty_staff_for_stamp',
        {
          p_stamp: stampId,
        },
      );
      if (notStaff)
        return reply({ error: 'not_staff', message: 'Not a stamp at your outlet.' }, 403);
      const staff = { membershipId: (membershipId as string | null) ?? null };
      if (body?.approve !== true) {
        const { error } = await admin.rpc('loyalty_apply', {
          p: {
            stampId,
            status: 'rejected',
            reason: 'Not approved at the counter',
            decidedBy: staff.membershipId,
          },
        });
        if (error) throw error;
        return reply({ status: 'rejected' });
      }
      const { data, error } = await admin.rpc('loyalty_stamp_context', { p_stamp: stampId });
      if (error) throw error;
      const ctx = data as Context;
      if (ctx.stamp.status !== 'pending') return reply({ status: ctx.stamp.status, repeat: true });
      return reply(await settle(admin, stampId, ctx, staff));
    }

    return reply({ error: 'unknown_action' }, 400);
  } catch (e) {
    console.error('[loyalty-stamp]', e);
    return reply({ error: 'server', message: 'Something went wrong. Try again in a moment.' }, 500);
  }
});
