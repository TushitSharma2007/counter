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
   * Placeholder until the short domain is bought (`.invalid` can never resolve).
   */
  stampLinkOrigin: 'https://stamp.invalid',
  support,
} as const;
