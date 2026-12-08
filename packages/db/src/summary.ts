// The daily summary's set-up, as the owner sees it: the hour it goes out, where it goes (Telegram
// chats and email addresses), what happened last time, a preview and a test send.
import { DailySummary } from '@repo/notify';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Db } from './client.ts';

export interface SummaryRecipient {
  id: string;
  channel: 'telegram' | 'email';
  address: string;
  /** A Telegram chat's name. */
  label: string | null;
  /** The latest send to it, if any. */
  last: {
    day: string;
    status: 'sending' | 'sent' | 'failed' | 'skipped';
    error: string | null;
    at: string;
  } | null;
}

export interface SummarySetup {
  sendHour: number;
  dayCloseHour: number;
  recipients: SummaryRecipient[];
}

export async function fetchSummarySetup(db: Db, orgId: string): Promise<SummarySetup> {
  const [settings, org, recipients, sends] = await Promise.all([
    db.from('summary_settings').select('send_hour').eq('org_id', orgId).maybeSingle(),
    db.from('orgs').select('day_close_hour').eq('id', orgId).single(),
    db
      .from('summary_recipients')
      .select('id, channel, address, label')
      .eq('org_id', orgId)
      .order('created_at')
      .limit(20),
    db
      .from('summary_sends')
      .select('recipient_id, business_date, status, error, created_at, sent_at')
      .eq('org_id', orgId)
      .order('created_at', { ascending: false })
      .limit(60),
  ]);
  for (const r of [settings, org, recipients, sends]) if (r.error) throw r.error;
  const last = new Map<string, SummaryRecipient['last']>();
  for (const s of sends.data ?? []) {
    if (!s.recipient_id || last.has(s.recipient_id)) continue;
    last.set(s.recipient_id, {
      day: s.business_date,
      status: s.status as NonNullable<SummaryRecipient['last']>['status'],
      error: s.error,
      at: s.sent_at ?? s.created_at,
    });
  }
  return {
    sendHour: settings.data?.send_hour ?? 23,
    dayCloseHour: org.data?.day_close_hour ?? 4,
    recipients: (recipients.data ?? []).map((r) => ({
      id: r.id,
      channel: r.channel === 'telegram' ? 'telegram' : 'email',
      address: r.address,
      label: r.label,
      last: last.get(r.id) ?? null,
    })),
  };
}

export async function saveSendHour(db: Db, orgId: string, hour: number): Promise<void> {
  const h = z.number().int().min(0).max(23).parse(hour);
  const { error } = await db
    .from('summary_settings')
    .upsert({ org_id: orgId, send_hour: h, updated_at: new Date().toISOString() });
  if (error) throw error;
}

export const SummaryEmail = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('That doesn’t look like an email address').max(254));

export async function addSummaryEmail(db: Db, orgId: string, email: string): Promise<void> {
  const address = SummaryEmail.parse(email);
  const { data: auth } = await db.auth.getUser();
  const { error } = await db.from('summary_recipients').insert({
    org_id: orgId,
    channel: 'email',
    address,
    added_by: auth.user?.id ?? null,
  });
  if (error?.code === '23505') throw new Error('That address gets it already');
  if (error?.code === '23514') throw new Error('Up to 5 email addresses');
  if (error) throw error;
}

export async function removeSummaryRecipient(db: Db, id: string): Promise<void> {
  const { error } = await db.from('summary_recipients').delete().eq('id', id);
  if (error) throw error;
}

/** A one-time code (10 minutes) the bot turns into a connected chat. */
export async function createTelegramLink(db: Db, orgId: string): Promise<string> {
  const { data, error } = await db.rpc('create_telegram_link', { p_org: orgId });
  if (error) throw error;
  return data;
}

/** The day's numbers, for the preview. */
export async function fetchDailySummary(db: Db, orgId: string, day: string): Promise<DailySummary> {
  const { data, error } = await db.rpc('daily_summary', { p_org: orgId, p_day: day });
  if (error) throw error;
  return DailySummary.parse(data);
}

export interface SummaryServices {
  /** The bot's username, when Telegram is set up on the server. */
  telegramBot: string | null;
  /** Whether email can be sent. */
  email: boolean;
}

export async function fetchSummaryServices(db: Db): Promise<SummaryServices> {
  const invoked = await db.functions.invoke<unknown>('daily-summary', { method: 'GET' });
  if (invoked.error) throw new Error('Couldn’t reach the server');
  return z.object({ telegramBot: z.string().nullable(), email: z.boolean() }).parse(invoked.data);
}

export interface TestResult {
  channel: 'telegram' | 'email';
  address: string;
  status: 'sent' | 'failed' | 'skipped';
  error?: string;
}

/** Sends today's summary so far to every recipient, marked as a test. */
export async function sendTestSummary(db: Db, orgId: string): Promise<TestResult[]> {
  const invoked = await db.functions.invoke<unknown>('daily-summary', {
    body: { test: true, orgId },
  });
  let body: unknown = invoked.data;
  if (invoked.error instanceof FunctionsHttpError) {
    body = await (invoked.error.context as Response).json().catch(() => null);
  } else if (invoked.error) {
    throw new Error('Couldn’t reach the server. Check your connection and try again.');
  }
  const parsed = z
    .object({
      results: z.array(
        z.object({
          channel: z.enum(['telegram', 'email']),
          address: z.string(),
          status: z.enum(['sent', 'failed', 'skipped']),
          error: z.string().optional(),
        }),
      ),
    })
    .or(z.object({ error: z.string() }))
    .parse(body);
  if ('error' in parsed) throw new Error(parsed.error);
  return parsed.results;
}
