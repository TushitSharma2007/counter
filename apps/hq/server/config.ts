// Where Counter HQ's settings come from:
// - `pnpm hq`: apps/hq/.env.local, your real Supabase project (the secret key stays in that file).
// - `pnpm hq:local` (mode "stack"): the local Supabase stack in Docker, keys read from `supabase status`.
import { brand } from '@repo/config/brand';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';
import type { HqConfig } from './api.ts';

export const HQ_PORT = 5285;
// The local test copy (pnpm hq:local, the e2e tests, the tutorial) runs on its own port, so a
// test can never reach a live HQ that is open on this PC.
export const HQ_STACK_PORT = 5286;
const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** Google sign-in for Counter HQ (an OAuth "Desktop app" client), from apps/hq/.env.local. */
function googleClient(mode: string, appDir: string): HqConfig['google'] {
  const env = loadEnv(mode === 'stack' ? 'development' : mode, appDir, 'HQ_GOOGLE_');
  const clientId = env.HQ_GOOGLE_CLIENT_ID ?? '';
  const clientSecret = env.HQ_GOOGLE_CLIENT_SECRET ?? '';
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}

function localStack(): Omit<HqConfig, 'google'> {
  let out: string;
  try {
    out = execSync('pnpm exec supabase status -o env', {
      cwd: repoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    throw new Error(
      'Counter HQ: the local database isn’t running. Start Docker, then pnpm db:start.',
    );
  }
  const value = (name: string) => new RegExp(`^${name}="([^"]*)"`, 'm').exec(out)?.[1] ?? '';
  return {
    url: value('API_URL'),
    secretKey: value('SECRET_KEY') || value('SERVICE_ROLE_KEY'),
    posUrl: 'http://localhost:5290',
    loyaltyUrl: 'http://localhost:5291',
    label: 'Local test database',
    port: HQ_STACK_PORT,
  };
}

export function hqConfig(mode: string, appDir: string): HqConfig {
  const google = googleClient(mode, appDir);
  if (mode === 'stack') return { ...localStack(), google };
  const env = loadEnv(mode, appDir, 'HQ_');
  const missing = ['HQ_SUPABASE_URL', 'HQ_SUPABASE_SECRET_KEY', 'HQ_POS_URL'].filter(
    (k) => !env[k],
  );
  if (missing.length > 0) {
    throw new Error(
      `Counter HQ: ${missing.join(', ')} missing. Copy apps/hq/.env.example to apps/hq/.env.local and fill it in.`,
    );
  }
  const url = env.HQ_SUPABASE_URL ?? '';
  return {
    url,
    secretKey: env.HQ_SUPABASE_SECRET_KEY ?? '',
    posUrl: env.HQ_POS_URL ?? '',
    // Loyalty-only cafés set up their password on the Imprint console.
    loyaltyUrl: env.HQ_LOYALTY_URL ?? brand.stampLinkOrigin,
    label: `Live database · ${new URL(url).hostname.split('.')[0] ?? ''}`,
    port: HQ_PORT,
    google,
  };
}
