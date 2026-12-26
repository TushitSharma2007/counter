import { ORG_GST_SCHEMES, type OrgGstScheme } from '@repo/pos-core';

/** A business's GST setting as stored; anything unknown reads as 'regular'. */
export function orgGstScheme(stored: string): OrgGstScheme {
  return (ORG_GST_SCHEMES as readonly string[]).includes(stored)
    ? (stored as OrgGstScheme)
    : 'regular';
}
