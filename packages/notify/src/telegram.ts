// Telegram Bot API, by plain fetch (works in Deno and Node). One bot serves every café; its token
// lives only in the edge functions' secrets.

type Fetch = typeof fetch;

/** Telegram's answer when a call fails: { ok: false, description }. */
async function call(
  token: string,
  method: string,
  body: Record<string, unknown>,
  fetchFn: Fetch = fetch,
): Promise<unknown> {
  const res = await fetchFn(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: unknown;
    description?: string;
  };
  if (!res.ok || json.ok !== true) {
    throw new Error(`Telegram ${method}: ${json.description ?? `HTTP ${res.status}`}`);
  }
  return json.result;
}

export async function sendTelegram(
  token: string,
  chatId: string,
  html: string,
  fetchFn?: Fetch,
): Promise<void> {
  await call(
    token,
    'sendMessage',
    {
      chat_id: chatId,
      text: html,
      parse_mode: 'HTML',
      link_preview_options: { is_disabled: true },
    },
    fetchFn,
  );
}

/** Points the bot at our webhook; Telegram then sends that secret with every update. */
export async function setTelegramWebhook(
  token: string,
  url: string,
  secret: string,
  fetchFn?: Fetch,
): Promise<{ username: string }> {
  await call(
    token,
    'setWebhook',
    { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true },
    fetchFn,
  );
  const me = (await call(token, 'getMe', {}, fetchFn)) as { username?: string };
  return { username: me.username ?? '' };
}

/** The webhook's secret, derived from the token so there is no second secret to keep. */
export async function webhookSecret(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`counter-webhook:${token}`),
  );
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** The one-time code in "/start <code>", as sent when the owner opens t.me/<bot>?start=<code>. */
export function startCode(text: string): string | null {
  const m = /^\/start(?:@\w+)?\s+([0-9a-f]{24})\s*$/.exec(text.trim());
  return m?.[1] ?? null;
}

/** A link that opens the bot with the code ready to send. */
export function telegramLink(botUsername: string, code: string): string {
  return `https://t.me/${botUsername}?start=${code}`;
}
