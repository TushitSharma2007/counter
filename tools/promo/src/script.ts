// The voiceover, one line per scene. Everything shown is built and live (CLAUDE.md, LOYALTY_SPEC):
// no invented features, numbers or customer claims.
export const SCRIPT = [
  { id: 'hook', text: 'Saturday rush. Twelve orders deep, and the internet drops.' },
  {
    id: 'billing',
    text: 'Counter doesn’t stop. Bills keep going, and sync the moment you’re back online.',
  },
  {
    id: 'discounts',
    text: 'Notes, tables and discounts, with GST worked out right. A big discount needs a manager’s PIN.',
  },
  {
    id: 'staff',
    text: 'Every cashier signs in with their own PIN, so every bill has a name on it.',
  },
  {
    id: 'drawer',
    text: 'Each counter keeps its cash drawer. At closing, the day goes into a log book, short or over.',
  },
  { id: 'dashboard', text: 'Wherever you are, every outlet’s sales are live on your phone.' },
  { id: 'reports', text: 'Reports by item, staff and hour, GST included, ready as Excel or PDF.' },
  {
    id: 'inventory',
    text: 'Recipes take stock out with every sale, so you know what’s running low.',
  },
  { id: 'profit', text: 'Add your expenses, and see your real profit, month by month.' },
  { id: 'customers', text: 'And regulars are greeted by name the moment their number is typed.' },
  {
    id: 'everywhere',
    text: 'On a tablet, a phone or a computer. Install it once, and it updates itself.',
  },
  { id: 'pivot', text: 'Now, the part your regulars will love.' },
  { id: 'tap', text: 'No app to install. They tap their phone on the stamp at your counter,' },
  { id: 'stamp', text: 'and the stamp lands on their card.' },
  { id: 'secure', text: 'Every tap works once, so a copied link can’t be reused.' },
  { id: 'redeem', text: 'Free coffee earned? They show the code. You confirm it in one tap.' },
  { id: 'end', text: 'Counter and Imprint. Billing and loyalty, built for Indian cafés.' },
] as const;

export type SegmentId = (typeof SCRIPT)[number]['id'];
