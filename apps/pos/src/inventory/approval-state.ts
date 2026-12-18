import type { StockOrder } from '@repo/db';

/** An order placed by anyone but the owner waits for the owner's approval. */
export const awaitingApproval = (o: Pick<StockOrder, 'status' | 'approvedAt'>) =>
  o.status === 'open' && o.approvedAt === null;
