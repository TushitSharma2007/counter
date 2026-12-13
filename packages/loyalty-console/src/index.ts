// Imprint's merchant console (CLAUDE.md §6.6): the same screens inside Counter and on the
// Imprint site for cafés that use another POS. Each app passes its own signed-in client.
export { Activity } from './Activity.tsx';
export { ConsoleProvider, useDb } from './context.tsx';
export { Customers } from './Customers.tsx';
export { Desk } from './Desk.tsx';
export { LoyaltyConsole } from './LoyaltyConsole.tsx';
export { LoyaltySettings, type ConsoleOutlet } from './LoyaltySettings.tsx';
export { RewardsLog } from './RewardsLog.tsx';
