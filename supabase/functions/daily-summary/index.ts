// The daily summary sender (docs/PARITY_PLAN.md §8).
//   POST {}                      the hourly run (GitHub Actions): sends every summary that is due.
//                                Public on purpose: it only ever sends what is due, once.
//   POST {test: true, orgId}     the owner's "Send a test now" (their session): today so far.
//   GET                          what is set up: the bot's username, and whether email works.
// Secrets: TELEGRAM_BOT_TOKEN; SUMMARY_FROM_EMAIL (+ SUMMARY_FROM_NAME) and BREVO_API_KEY or
// RESEND_API_KEY. Without them that channel is skipped and the send log says why.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  currentDay,
  DailySummary,
  dueDay,
  emailFromEnv,
  sendTelegram,
  summaryEmail,
  summaryTelegram,
} from '../../../packages/notify/src/index.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const noSession = { persistSession: false, autoRefreshToken: false };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};

function reply(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

interface Recipient {
  id: string;
  channel: 'telegram' | 'email';
  address: string;
}

type Outcome = { status: 'sent' } | { status: 'failed' | 'skipped'; error: string };

const email = emailFromEnv((name) => Deno.env.get(name));

async function deliver(summary: DailySummary, r: Recipient, test: boolean): Promise<Outcome> {
  try {
    if (r.channel === 'telegram') {
      if (!botToken) return { status: 'skipped', error: 'Telegram isn’t set up yet' };
      const text = summaryTelegram(summary);
      await sendTelegram(botToken, r.address, test ? `<i>Test</i>\n${text}` : text);
    } else {
      if (!email) return { status: 'skipped', error: 'Email isn’t set up yet' };
      const m = summaryEmail(summary);
      await email.send({ to: r.address, ...m, subject: test ? `Test: ${m.subject}` : m.subject });
    }
    return { status: 'sent' };
  } catch (e) {
    return { status: 'failed', error: (e instanceof Error ? e.message : String(e)).slice(0, 300) };
  }
}

async function summaryFor(db: SupabaseClient, orgId: string, day: string): Promise<DailySummary> {
  const { data, error } = await db.rpc('daily_summary', { p_org: orgId, p_day: day });
  if (error) throw error;
  return DailySummary.parse(data);
}

async function recipientsOf(db: SupabaseClient, orgId: string): Promise<Recipient[]> {
  const { data, error } = await db
    .from('summary_recipients')
    .select('id, channel, address')
    .eq('org_id', orgId)
    .limit(20);
  if (error) throw error;
  return data as Recipient[];
}

/** The hourly run: every café whose summary is due and not yet sent to a recipient. */
async function run(db: SupabaseClient, now: Date) {
  const counts = { sent: 0, failed: 0, skipped: 0 };
  const { data: orgs, error } = await db.rpc('summary_due_orgs');
  if (error) throw error;
  for (const org of orgs as {
    org_id: string;
    send_hour: number;
    day_close_hour: number;
    locked: boolean;
  }[]) {
    const day = dueDay(now, org.send_hour, org.day_close_hour);
    if (!day || org.locked) continue;
    try {
      const summary = await summaryFor(db, org.org_id, day);
      for (const r of await recipientsOf(db, org.org_id)) {
        // Claim this recipient's send for the day first: a second run finds it taken.
        const { data: claimed } = await db
          .from('summary_sends')
          .upsert(
            {
              org_id: org.org_id,
              business_date: day,
              recipient_id: r.id,
              channel: r.channel,
              status: 'sending',
            },
            { onConflict: 'org_id,business_date,recipient_id', ignoreDuplicates: true },
          )
          .select('id');
        const id = claimed?.[0]?.id as string | undefined;
        if (!id) continue;
        const outcome = await deliver(summary, r, false);
        counts[outcome.status] += 1;
        await db
          .from('summary_sends')
          .update({
            status: outcome.status,
            error: outcome.status === 'sent' ? null : outcome.error,
            sent_at: outcome.status === 'sent' ? new Date().toISOString() : null,
          })
          .eq('id', id);
      }
    } catch (e) {
      console.error('daily-summary', org.org_id, e);
      counts.failed += 1;
    }
  }
  return counts;
}

/** A test from the owner: the summary so far today, to every recipient. Not logged. */
async function test(db: SupabaseClient, authorization: string, orgId: string, now: Date) {
  const asUser = createClient(url, anonKey, {
    auth: noSession,
    global: { headers: { Authorization: authorization } },
  });
  const { data: org } = await db.from('orgs').select('day_close_hour').eq('id', orgId).single();
  const day = currentDay(now, (org?.day_close_hour as number | undefined) ?? 4);
  // daily_summary refuses anyone but the owner, so this is also the permission check.
  const summary = await summaryFor(asUser, orgId, day);
  const results = [];
  for (const r of await recipientsOf(db, orgId)) {
    results.push({ channel: r.channel, address: r.address, ...(await deliver(summary, r, true)) });
  }
  return results;
}

let botName: string | null | undefined;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const db = createClient(url, serviceKey, { auth: noSession });

  if (req.method === 'GET') {
    if (botName === undefined && botToken) {
      const res = await fetch(`https://api.telegram.org/bot${botToken}/getMe`).catch(() => null);
      const me = (await res?.json().catch(() => null)) as { result?: { username?: string } } | null;
      botName = me?.result?.username ?? null;
    }
    return reply({ telegramBot: botName ?? null, email: email !== null });
  }
  if (req.method !== 'POST') return reply({ error: 'GET or POST' }, 405);

  const body = (await req.json().catch(() => ({}))) as { test?: boolean; orgId?: string };
  const now = new Date();
  try {
    if (body.test) {
      const authorization = req.headers.get('Authorization') ?? '';
      if (!body.orgId || !/^Bearer .+/.test(authorization)) {
        return reply({ error: 'Sign in as the owner' }, 401);
      }
      return reply({ results: await test(db, authorization, body.orgId, now) });
    }
    return reply(await run(db, now));
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    const refused = /owner/i.test(message);
    return reply(
      { error: refused ? 'Only the owner can send a test' : message },
      refused ? 403 : 500,
    );
  }
});
