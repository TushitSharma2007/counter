import { createDb, readDbConfig } from '@repo/db';

// The merchant console's own sign-in (owners and managers, email and password), kept apart
// from a customer's card session on the same site. Loaded only on /merchant pages.
export const merchantDb = createDb(readDbConfig(import.meta.env), {
  storageKey: 'imprint.merchant',
});
