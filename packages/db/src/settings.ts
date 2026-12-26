// Outlet and business details the owner keeps up to date (receipts, UPI QR, GST).
import type { Db } from './client.ts';
import { orgGstScheme } from './gst.ts';
import type { OrgGstScheme } from '@repo/pos-core';

/** A typed-in value, or null when left blank. */
function blank(value: string | null | undefined): string | null {
  const t = value?.trim() ?? '';
  return t === '' ? null : t;
}

export interface OutletDetails {
  id: string;
  name: string;
  address: string | null;
  city: string | null;
  upiVpa: string | null;
  /** Kitchen tickets (KOTs) and the live kitchen view. */
  kotsEnabled: boolean;
  /** Receipts ask "How was it?" with a QR. */
  feedbackEnabled: boolean;
  /** When the outlet should open and close, "09:00" (IST); null when not set. */
  opensAt: string | null;
  closesAt: string | null;
}

/** "09:00:00" from the database, as "09:00". */
const hhmm = (t: string | null) => (t ? t.slice(0, 5) : null);

export interface BusinessDetails {
  id: string;
  name: string;
  gstin: string | null;
  gstScheme: OrgGstScheme;
  pricesIncludeTax: boolean;
}

export async function fetchOutletDetails(db: Db, outletId: string): Promise<OutletDetails> {
  const { data, error } = await db
    .from('outlets')
    .select('id, name, address, city, upi_vpa, kots_enabled, feedback_enabled, opens_at, closes_at')
    .eq('id', outletId)
    .single();
  if (error) throw error;
  return {
    id: data.id,
    name: data.name,
    address: data.address,
    city: data.city,
    upiVpa: data.upi_vpa,
    kotsEnabled: data.kots_enabled,
    feedbackEnabled: data.feedback_enabled,
    opensAt: hhmm(data.opens_at),
    closesAt: hhmm(data.closes_at),
  };
}

export async function updateOutletDetails(db: Db, o: OutletDetails): Promise<void> {
  const { error } = await db
    .from('outlets')
    .update({
      name: o.name.trim(),
      address: blank(o.address),
      city: blank(o.city),
      upi_vpa: blank(o.upiVpa),
      kots_enabled: o.kotsEnabled,
      feedback_enabled: o.feedbackEnabled,
      opens_at: blank(o.opensAt),
      closes_at: blank(o.closesAt),
    })
    .eq('id', o.id);
  if (error) throw error;
}

export async function fetchBusinessDetails(db: Db, orgId: string): Promise<BusinessDetails> {
  const { data, error } = await db
    .from('orgs')
    .select('id, name, gstin, gst_scheme, prices_include_tax')
    .eq('id', orgId)
    .single();
  if (error) throw error;
  return {
    id: data.id,
    name: data.name,
    gstin: data.gstin,
    gstScheme: orgGstScheme(data.gst_scheme),
    pricesIncludeTax: data.prices_include_tax,
  };
}

export async function updateBusinessDetails(db: Db, b: BusinessDetails): Promise<void> {
  const { error } = await db
    .from('orgs')
    .update({
      name: b.name.trim(),
      gstin: blank(b.gstin)?.toUpperCase() ?? null,
      gst_scheme: b.gstScheme,
      prices_include_tax: b.pricesIncludeTax,
    })
    .eq('id', b.id);
  if (error) throw error;
}
