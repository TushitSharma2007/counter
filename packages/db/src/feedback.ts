// What customers said after a visit, for the owner and managers. The rating page itself uses the
// small client in lite.ts.
import { z } from 'zod';
import type { Db } from './client.ts';

const FeedbackReport = z.object({
  /** How many gave 1, 2, 3, 4 and 5 stars. */
  counts: z.array(z.number()).length(5),
  /** Bills in the same days, to see how many customers answer. */
  bills: z.number(),
  latest: z.array(
    z.object({
      orderId: z.string(),
      rating: z.number(),
      comment: z.string().nullable(),
      at: z.string(),
      outlet: z.string(),
      billNumber: z.string(),
      totalPaise: z.number(),
      customerPhone: z.string().nullable(),
    }),
  ),
});
export type FeedbackReport = z.infer<typeof FeedbackReport>;

export async function fetchFeedback(
  db: Db,
  f: { orgId: string; from: string; to: string; outletId?: string },
): Promise<FeedbackReport> {
  const { data, error } = await db.rpc('feedback_report', {
    p_org: f.orgId,
    p_from: f.from,
    p_to: f.to,
    ...(f.outletId ? { p_outlet: f.outletId } : {}),
  });
  if (error) throw error;
  return FeedbackReport.parse(data);
}
