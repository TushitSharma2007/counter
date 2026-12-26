// Requests and responses of Counter HQ, the seller's console. Shared by the HQ page (browser) and
// the HQ server on the seller's PC, so this file imports nothing but zod and config.
import { MODULES } from '@repo/config';
import { z } from 'zod';

const isoDate = z.iso.date('Pick a date');
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === '' ? undefined : v))
    .optional();

/** 'unregistered': the café has no GST registration; its bills carry no GST. */
export const GST_SCHEMES = ['regular', 'composition', 'unregistered'] as const;
export type GstScheme = (typeof GST_SCHEMES)[number];

export const PAYMENT_METHODS = ['upi', 'bank', 'cash', 'card', 'cheque', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const OutletDraft = z.object({
  name: z.string().trim().min(1, 'Name the outlet').max(120),
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9]{2,6}$/, 'Codes are 2–6 letters or digits, e.g. ARC'),
  city: optionalText(80),
  upiVpa: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9._-]{2,255}@[A-Za-z]{2,64}$/, 'That doesn’t look like a UPI ID')
    .optional()
    .or(z.literal('').transform(() => undefined)),
});
export type OutletDraft = z.input<typeof OutletDraft>;

export const PeriodInput = z
  .object({
    id: z.uuid().optional(),
    startsOn: isoDate,
    endsOn: isoDate,
    amountPaise: z.number().int().min(0).max(10_000_000_00),
    paidOn: isoDate.nullable(),
    method: z.enum(PAYMENT_METHODS).nullable(),
    reference: optionalText(120),
    note: optionalText(500),
  })
  .refine((p) => p.endsOn >= p.startsOn, { message: 'Ends before it starts', path: ['endsOn'] })
  .refine((p) => (p.paidOn === null) === (p.method === null), {
    message: 'Give both the date paid and how',
    path: ['method'],
  });
export type PeriodInput = z.input<typeof PeriodInput>;

export const CreateCafe = z
  .object({
    name: z.string().trim().min(1, 'Name the business').max(120),
    ownerName: z.string().trim().min(1, 'Give the owner’s name').max(120),
    ownerEmail: z.email('That doesn’t look like an email'),
    ownerPhone: z
      .string()
      .trim()
      .regex(/^[6-9]\d{9}$/, 'Use a 10-digit mobile number')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    gstScheme: z.enum(GST_SCHEMES),
    gstin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'That isn’t a valid GSTIN')
      .optional()
      .or(z.literal('').transform(() => undefined)),
    modules: z.array(z.enum(MODULES)).min(1, 'Switch on at least one module'),
    outlets: z.array(OutletDraft).min(1, 'Add at least one outlet').max(50),
    period: PeriodInput,
  })
  .refine(
    (c) => new Set(c.outlets.map((o) => o.code.trim().toUpperCase())).size === c.outlets.length,
    {
      message: 'Each outlet needs its own code',
      path: ['outlets'],
    },
  );
export type CreateCafe = z.input<typeof CreateCafe>;

export const UpdateCafe = z.object({
  name: z.string().trim().min(1, 'Name the business').max(120),
  gstScheme: z.enum(GST_SCHEMES),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, 'That isn’t a valid GSTIN')
    .optional()
    .or(z.literal('').transform(() => undefined)),
  modules: z.array(z.enum(MODULES)).min(1, 'Switch on at least one module'),
  graceDays: z.number().int().min(0).max(60),
});
export type UpdateCafe = z.input<typeof UpdateCafe>;

export type SubscriptionState = 'none' | 'active' | 'grace' | 'locked';

export interface Subscription {
  state: SubscriptionState;
  endsOn: string | null;
  graceUntil: string | null;
  /** Days until the end (negative once it has ended). */
  daysLeft: number | null;
}

export interface CafeSummary {
  id: string;
  customerCode: string;
  name: string;
  createdAt: string;
  modules: string[];
  owner: { name: string; email: string; phone: string | null } | null;
  outlets: number;
  tablets: number;
  bills30: number;
  lastBillAt: string | null;
  unpaidPaise: number;
  subscription: Subscription;
}

export interface Period {
  id: string;
  startsOn: string;
  endsOn: string;
  amountPaise: number;
  paidOn: string | null;
  method: PaymentMethod | null;
  reference: string | null;
  note: string | null;
}

export interface CafeDetail {
  id: string;
  customerCode: string;
  name: string;
  slug: string;
  createdAt: string;
  modules: string[];
  gstScheme: GstScheme;
  gstin: string | null;
  graceDays: number;
  subscription: Subscription;
  outlets: {
    id: string;
    name: string;
    code: string;
    city: string | null;
    upiVpa: string | null;
    isActive: boolean;
    tablets: number;
    bills30: number;
  }[];
  people: {
    membershipId: string;
    userId: string;
    name: string;
    role: string;
    phone: string | null;
    email: string | null;
    isActive: boolean;
    lastSignInAt: string | null;
  }[];
  periods: Period[];
}

/** A one-time link the owner opens to set their password (sent by WhatsApp, not email). */
export interface SetupLink {
  link: string;
  email: string;
}

/** A café's Google folder and one sheet per outlet, with how the last update went. */
export interface CafeSheets {
  folderUrl: string | null;
  /** Every outlet together: the owner dashboard. */
  dashboardUrl?: string | null;
  sharedWith: string[];
  outlets: {
    outletId: string;
    name: string;
    url: string | null;
    /** The monthly accounts workbook for the CA. */
    accountsUrl?: string | null;
    lastSyncedAt: string | null;
    lastError: string | null;
  }[];
}

/** A café's link to Hazri (staff attendance): which Hazri shop each outlet is. The key never leaves HQ's server. */
export interface CafeHazri {
  linked: boolean;
  hazriName: string | null;
  outlets: { outletId: string; name: string; shopId: string | null; shopName: string | null }[];
}

/** What Hazri says a key belongs to, to pick the shops. */
export interface HazriShops {
  hazriName: string;
  shops: { id: string; name: string }[];
}

export interface HazriSave {
  /** Left out: keep the saved key. */
  key?: string;
  hazriName?: string;
  outlets: { outletId: string; shopId: string; shopName: string }[];
}
