// The Telegram bot. Telegram posts every message here, with the secret set at setup.
//   /start <code>  connects this chat to the café whose owner made the code (one-time, 10 min)
//   /stop          stops summaries to this chat
// Setup, once after TELEGRAM_BOT_TOKEN is set: POST {"setup": true} (no secret needed: it only
// points the bot at this same function). Returns the bot's username.
import { createClient } from '@supabase/supabase-js';
import {
  sendTelegram,
  setTelegramWebhook,
  startCode,
  webhookSecret,
} from '../../../packages/notify/src/index.ts';
import { brand } from '../../../packages/config/src/brand.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const botToken = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';

interface Update {
  message?: {
    text?: string;
    chat: { id: number; type: string; title?: string; first_name?: string; last_name?: string };
  };
}

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ok = () => new Response('ok');

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!botToken) return new Response('Telegram isn’t set up', { status: 503 });
  const secret = await webhookSecret(botToken);
  const body = (await req.json().catch(() => ({}))) as Update & { setup?: boolean };

  if (req.headers.get('X-Telegram-Bot-Api-Secret-Token') !== secret) {
    if (body.setup !== true) return new Response('Not from Telegram', { status: 401 });
    const self = `${url}/functions/v1/telegram-webhook`;
    const { username } = await setTelegramWebhook(botToken, self, secret);
    return Response.json({ username });
  }

  const message = body.message;
  if (!message?.text) return ok();
  const chat = String(message.chat.id);
  const say = (text: string) => sendTelegram(botToken, chat, text).catch(() => undefined);
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const code = startCode(message.text);
  if (code) {
    const label =
      message.chat.title ??
      [message.chat.first_name, message.chat.last_name].filter(Boolean).join(' ');
    const { data: orgName } = await db.rpc('claim_telegram_link', {
      p_code: code,
      p_chat: chat,
      p_label: label,
    });
    await say(
      typeof orgName === 'string'
        ? `Connected to <b>${esc(orgName)}</b>. Its daily summary will come here.\nSend /stop to stop it.`
        : `That link has expired or was used already. In ${brand.pos.name}, open Daily summary and tap Connect Telegram again.`,
    );
    return ok();
  }

  if (/^\/stop\b/.test(message.text.trim())) {
    await db.from('summary_recipients').delete().eq('channel', 'telegram').eq('address', chat);
    await say('Stopped. No more daily summaries in this chat.');
    return ok();
  }

  await say(
    `This bot sends a café's daily summary from ${brand.pos.name}. To connect, the owner opens Daily summary in ${brand.pos.name} and taps Connect Telegram.\nSend /stop to stop summaries here.`,
  );
  return ok();
});
