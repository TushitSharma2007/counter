// EmailAdapter: Brevo or Resend (both have free tiers), by plain fetch. Which one is used depends
// on which key is set in the edge functions' secrets; feature code only sees EmailAdapter.

import { brand } from '../../config/src/brand.ts';

type Fetch = typeof fetch;

export interface EmailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

export interface EmailAdapter {
  readonly provider: 'brevo' | 'resend';
  send(message: EmailMessage): Promise<void>;
}

export interface Sender {
  email: string;
  name: string;
}

async function check(res: Response, provider: string): Promise<void> {
  if (res.ok) return;
  const body = await res.text().catch(() => '');
  throw new Error(`${provider}: HTTP ${res.status} ${body.slice(0, 200)}`);
}

export function brevoAdapter(apiKey: string, from: Sender, fetchFn: Fetch = fetch): EmailAdapter {
  return {
    provider: 'brevo',
    async send(m) {
      const res = await fetchFn('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': apiKey,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          sender: from,
          to: [{ email: m.to }],
          subject: m.subject,
          htmlContent: m.html,
          textContent: m.text,
        }),
      });
      await check(res, 'Brevo');
    },
  };
}

export function resendAdapter(apiKey: string, from: Sender, fetchFn: Fetch = fetch): EmailAdapter {
  return {
    provider: 'resend',
    async send(m) {
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from: `${from.name} <${from.email}>`,
          to: [m.to],
          subject: m.subject,
          html: m.html,
          text: m.text,
        }),
      });
      await check(res, 'Resend');
    },
  };
}

/** The adapter for whichever key is set, or null when email isn't set up yet. */
export function emailFromEnv(
  env: (name: string) => string | undefined,
  fetchFn?: Fetch,
): EmailAdapter | null {
  const email = env('SUMMARY_FROM_EMAIL');
  if (!email) return null;
  const from = { email, name: env('SUMMARY_FROM_NAME') ?? brand.pos.name };
  const brevo = env('BREVO_API_KEY');
  if (brevo) return brevoAdapter(brevo, from, fetchFn);
  const resend = env('RESEND_API_KEY');
  if (resend) return resendAdapter(resend, from, fetchFn);
  return null;
}
