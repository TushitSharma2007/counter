import type { Reconciliation } from '@repo/pos-core';
import { cx, formatINR, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { differenceText } from '../lib/cash.ts';

const MODE = { cash: 'Cash', upi: 'UPI', card: 'Card' } as const;

function Difference({ paise }: { paise: number | null }) {
  if (paise === null) return <span className="text-ink-3">Not checked</span>;
  return (
    <span className={cx(paise < 0 && 'text-danger', paise === 0 && 'text-success')}>
      {differenceText(paise)}
    </span>
  );
}

/** POS against actual for each mode, and the final across the modes that were checked. */
export function CashCheck({ check, className }: { check: Reconciliation; className?: string }) {
  return (
    <Table aria-label="POS against actual" className={className}>
      <THead>
        <tr>
          <Th>Mode</Th>
          <Th numeric>POS</Th>
          <Th numeric>Actual</Th>
          <Th numeric>Difference</Th>
        </tr>
      </THead>
      <TBody>
        {check.rows.map((r) => (
          <Tr key={r.mode}>
            <Td>{MODE[r.mode]}</Td>
            <Td numeric>{formatINR(r.posPaise)}</Td>
            <Td numeric className={cx(r.actualPaise === null && 'text-ink-3')}>
              {r.actualPaise === null ? '–' : formatINR(r.actualPaise)}
            </Td>
            <Td numeric>
              <Difference paise={r.differencePaise} />
            </Td>
          </Tr>
        ))}
        <Tr className="border-t border-line-strong font-semibold">
          <Td>Final</Td>
          <Td numeric>{formatINR(check.final.posPaise)}</Td>
          <Td numeric>{formatINR(check.final.actualPaise)}</Td>
          <Td numeric>
            <Difference paise={check.final.differencePaise} />
          </Td>
        </Tr>
      </TBody>
    </Table>
  );
}
