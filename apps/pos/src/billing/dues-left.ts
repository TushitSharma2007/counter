/** A bill left on due, as the Bills list sees it. */
export interface DueBill {
  id: string;
  phone: string;
  /** What the bill put on due. */
  duePaise: number;
  createdAt: string;
}

/** A due paid back on this device. */
export interface DuePayment {
  phone: string;
  amountPaise: number;
  /** Not on the server yet, so not in its balance. */
  queued: boolean;
}

/**
 * What each bill on due still owes. Paying back clears the oldest bills first, so the newest bills
 * keep what is left. The customer's balance comes from the server when it is known (it counts
 * payments at every counter), less payments here still waiting to sync; offline, it is these
 * bills less every payment taken here.
 */
export function duesLeft(
  bills: DueBill[],
  payments: DuePayment[],
  serverBalance: ReadonlyMap<string, number>,
): Map<string, number> {
  const left = new Map<string, number>();
  const phones = new Set(bills.map((b) => b.phone));
  for (const phone of phones) {
    const mine = bills
      .filter((b) => b.phone === phone)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const paidHere = payments.filter((p) => p.phone === phone);
    const server = serverBalance.get(phone);
    let owed =
      server !== undefined
        ? server - sum(paidHere.filter((p) => p.queued))
        : sum(mine.map((b) => ({ amountPaise: b.duePaise }))) - sum(paidHere);
    for (const bill of mine) {
      const part = Math.max(0, Math.min(bill.duePaise, owed));
      left.set(bill.id, part);
      owed -= part;
    }
  }
  return left;
}

function sum(rows: { amountPaise: number }[]): number {
  return rows.reduce((s, r) => s + r.amountPaise, 0);
}
