/** Who café owners contact about their subscription. Shown when it is ending or locked. */
const support: { name: string; phone: string } = {
  name: 'Counter support',
  phone: '+91 91833 11558',
};

/** Product and domain names. Rename products here only. */
export const brand = {
  pos: { name: 'Counter' },
  loyalty: { name: 'Imprint' },
  /**
   * Origin used ONLY for NFC tag and QR links (`/s/…` and `/q/…`).
   * It is written into physical tags, so once real tags exist it must never change.
   * Pilot (12 Dec 2026): the loyalty site's own workers.dev address. Pilot tags keep a write
   * password (loyalty_stamp_points.tag_password), so they can be rewritten once the short
   * domain is bought; after that, it must never change.
   */
  stampLinkOrigin: 'https://imprint-card.acceleron-ai-worker.workers.dev',
  support,
} as const;
