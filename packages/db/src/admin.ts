// Counter HQ's database access, with the secret key. Server-side only, on the seller's own PC:
// imported as `@repo/db/admin`, never from the main entry, so a browser app can't pull it in.
import { createClient } from '@supabase/supabase-js';
import type { Database, Json } from '@repo/types';
import type { Db } from './client.ts';
import {
  CreateCafe,
  OutletDraft,
  PeriodInput,
  UpdateCafe,
  type CafeDetail,
  type CafeHazri,
  type HazriSave,
  type CafeSheets,
  type CafeSummary,
  type SetupLink,
} from './contracts/hq.ts';

export * from './contracts/hq.ts';

/** A client with the secret key. Only `createAdminDb` makes one. */
export type AdminDb = Db & { readonly __admin: true };

export interface AdminConfig {
  url: string;
  secretKey: string;
}

function isSecretKey(key: string): boolean {
  if (key.startsWith('sb_secret_')) return true;
  try {
    const payload = key.split('.')[1] ?? '';
    const json = atob(payload.replace(/-/g, '+').replace(/_/g, '/'));
    return (JSON.parse(json) as { role?: unknown }).role === 'service_role';
  } catch {
    return false;
  }
}

export function createAdminDb(config: AdminConfig): AdminDb {
  if (!/^https?:\/\//.test(config.url)) throw new Error('HQ_SUPABASE_URL must be an http(s) URL');
  if (!isSecretKey(config.secretKey)) {
    throw new Error(
      'HQ_SUPABASE_SECRET_KEY must be the secret key (sb_secret_…), not the publishable one',
    );
  }
  return createClient<Database>(config.url, config.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }) as AdminDb;
}

/** Something the seller can fix, worded for them. */
export class HqError extends Error {}

function fail(error: { code?: string; message: string }): never {
  if (error.code === '23505' || error.code === '22023' || error.code === '23514') {
    throw new HqError(
      error.message.includes('outlets_org_id_code_key')
        ? 'That outlet code is already used at this café.'
        : error.message,
    );
  }
  throw new Error(error.message);
}

export async function listCafes(db: AdminDb): Promise<CafeSummary[]> {
  const { data, error } = await db.rpc('hq_list_cafes');
  if (error) fail(error);
  return data as unknown as CafeSummary[];
}

export async function getCafe(db: AdminDb, orgId: string): Promise<CafeDetail | null> {
  const { data, error } = await db.rpc('hq_cafe', { p_org: orgId });
  if (error) fail(error);
  return (data as unknown as CafeDetail | null) ?? null;
}

/** Where an owner's set-up link lands: Counter, or the Imprint console for loyalty-only cafés. */
export interface SetupSites {
  pos: string;
  loyalty: string;
}

export const welcomeFor = (sites: SetupSites, modules: readonly string[]) =>
  modules.includes('pos')
    ? `${sites.pos.replace(/\/$/, '')}/welcome`
    : `${sites.loyalty.replace(/\/$/, '')}/merchant/welcome`;

/**
 * The link the owner gets: our own /welcome page carrying the one-time code, not Supabase's
 * sign-in link. Nothing is used up until the owner presses Continue there, so WhatsApp and email
 * link previews (which open links by themselves) can't spend it, and no redirect is involved.
 */
function setupLink(
  welcome: string,
  props: { hashed_token: string; verification_type: string },
): string {
  const url = new URL(welcome);
  url.searchParams.set('token', props.hashed_token);
  url.searchParams.set('type', props.verification_type === 'invite' ? 'invite' : 'magiclink');
  return url.toString();
}

/**
 * Signs up a café: its owner's login, the business, outlets and first period. Returns a link the
 * owner opens to set their password. If the business can't be created, a new login is removed.
 */
export async function createCafe(
  db: AdminDb,
  input: CreateCafe,
  sites: SetupSites,
): Promise<{ id: string; customerCode: string } & SetupLink> {
  const cafe = CreateCafe.parse(input);
  const email = cafe.ownerEmail.toLowerCase();
  const welcome = welcomeFor(sites, cafe.modules);

  let created = true;
  let link = await db.auth.admin.generateLink({
    type: 'invite',
    email,
    options: { redirectTo: welcome, data: { full_name: cafe.ownerName } },
  });
  if (link.error?.code === 'email_exists') {
    // They already have a login (e.g. staff elsewhere was removed); sign-in link instead.
    created = false;
    link = await db.auth.admin.generateLink({
      type: 'magiclink',
      email,
      options: { redirectTo: welcome },
    });
  }
  if (link.error) throw new Error(link.error.message);
  const userId = link.data.user.id;

  const { data, error } = await db.rpc('hq_create_cafe', {
    p: {
      name: cafe.name,
      ownerUserId: userId,
      ownerName: cafe.ownerName,
      ownerPhone: cafe.ownerPhone ? `+91${cafe.ownerPhone}` : null,
      gstScheme: cafe.gstScheme,
      gstin: cafe.gstin ?? null,
      modules: cafe.modules,
      outlets: cafe.outlets,
      period: cafe.period,
    } as unknown as Json,
  });
  if (error) {
    if (created) await db.auth.admin.deleteUser(userId);
    fail(error);
  }
  const result = data as unknown as { id: string; customerCode: string };
  return { ...result, link: setupLink(welcome, link.data.properties), email };
}

/** A fresh one-time sign-in link for the café's owner, e.g. when the first one expired. */
export async function ownerSetupLink(
  db: AdminDb,
  orgId: string,
  sites: SetupSites,
): Promise<SetupLink> {
  const { data, error } = await db.rpc('hq_owner', { p_org: orgId });
  if (error) fail(error);
  const owner = data as unknown as { email: string } | null;
  if (!owner) throw new HqError('This café has no owner.');
  const cafe = await getCafe(db, orgId);
  const welcome = welcomeFor(sites, cafe?.modules ?? ['pos']);
  const link = await db.auth.admin.generateLink({
    type: 'magiclink',
    email: owner.email,
    options: { redirectTo: welcome },
  });
  if (link.error) throw new Error(link.error.message);
  return { link: setupLink(welcome, link.data.properties), email: owner.email };
}

export async function updateCafe(db: AdminDb, orgId: string, input: UpdateCafe): Promise<void> {
  const cafe = UpdateCafe.parse(input);
  const { error } = await db.rpc('hq_update_cafe', {
    p: { id: orgId, ...cafe, gstin: cafe.gstin ?? null } as unknown as Json,
  });
  if (error) fail(error);
}

export async function addOutlet(db: AdminDb, orgId: string, input: OutletDraft): Promise<string> {
  const outlet = OutletDraft.parse(input);
  const { data, error } = await db.rpc('hq_add_outlet', {
    p: { orgId, ...outlet } as unknown as Json,
  });
  if (error) fail(error);
  return data;
}

export async function savePeriod(db: AdminDb, orgId: string, input: PeriodInput): Promise<string> {
  const period = PeriodInput.parse(input);
  const { data, error } = await db.rpc('hq_save_period', {
    p: { orgId, ...period } as unknown as Json,
  });
  if (error) fail(error);
  return data;
}

export async function deletePeriod(db: AdminDb, orgId: string, periodId: string): Promise<void> {
  const { error } = await db.rpc('hq_delete_period', { p_org: orgId, p_id: periodId });
  if (error) fail(error);
}

export async function cafeSheets(db: AdminDb, orgId: string): Promise<CafeSheets> {
  const [outlets, sheets, folder] = await Promise.all([
    db
      .from('outlets')
      .select('id, name')
      .eq('org_id', orgId)
      .eq('is_active', true)
      .eq('is_store', false)
      .order('name')
      .limit(100),
    db
      .from('outlet_sheets')
      .select('outlet_id, spreadsheet_id, last_synced_at, last_error')
      .eq('org_id', orgId)
      .limit(100),
    db.from('org_sheets').select('folder_id, shared_with').eq('org_id', orgId).maybeSingle(),
  ]);
  for (const r of [outlets, sheets, folder]) if (r.error) throw r.error;
  const byOutlet = new Map((sheets.data ?? []).map((s) => [s.outlet_id, s]));
  return {
    folderUrl: folder.data
      ? `https://drive.google.com/drive/folders/${folder.data.folder_id}`
      : null,
    sharedWith: folder.data?.shared_with ?? [],
    outlets: (outlets.data ?? []).map((o) => {
      const s = byOutlet.get(o.id);
      return {
        outletId: o.id,
        name: o.name,
        url: s?.spreadsheet_id
          ? `https://docs.google.com/spreadsheets/d/${s.spreadsheet_id}/edit`
          : null,
        lastSyncedAt: s?.last_synced_at ?? null,
        lastError: s?.last_error ?? null,
      };
    }),
  };
}

/** A café's Hazri link: the Hazri business's name and each outlet's shop (never the key). */
export async function cafeHazri(db: AdminDb, orgId: string): Promise<CafeHazri> {
  const [outlets, got] = await Promise.all([
    db
      .from('outlets')
      .select('id, name')
      .eq('org_id', orgId)
      .eq('is_active', true)
      .eq('is_store', false)
      .order('name')
      .limit(100),
    db.rpc('hazri_link_get', { p_org: orgId }),
  ]);
  if (outlets.error) throw outlets.error;
  if (got.error) throw got.error;
  const link = got.data as {
    name: string;
    outlets: { outletId: string; shopId: string; shopName: string }[];
  } | null;
  return {
    linked: link !== null,
    hazriName: link?.name ?? null,
    outlets: outlets.data.map((o) => {
      const m = link?.outlets.find((x) => x.outletId === o.id);
      return {
        outletId: o.id,
        name: o.name,
        shopId: m?.shopId ?? null,
        shopName: m?.shopName ?? null,
      };
    }),
  };
}

export async function saveCafeHazri(db: AdminDb, orgId: string, input: HazriSave): Promise<void> {
  const { error } = await db.rpc('hazri_link_save', {
    p_org: orgId,
    // Null keeps the saved key (the generated types don't know the SQL takes null).
    p_key: input.key ?? (null as unknown as string),
    p_name: input.hazriName ?? (null as unknown as string),
    p_outlets: input.outlets as unknown as Json,
  });
  if (error) throw new HqError(error.message);
}

export async function removeCafeHazri(db: AdminDb, orgId: string): Promise<void> {
  const { error } = await db.rpc('hazri_link_remove', { p_org: orgId });
  if (error) throw new HqError(error.message);
}

/** The saved key, for HQ's server to list the Hazri shops again. Never sent to the page. */
export async function cafeHazriKey(db: AdminDb, orgId: string): Promise<string | null> {
  const { data, error } = await db.rpc('hazri_link_get', { p_org: orgId });
  if (error) throw error;
  return (data as { key: string } | null)?.key ?? null;
}
