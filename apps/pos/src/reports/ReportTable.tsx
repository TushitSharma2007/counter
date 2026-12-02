import { Button, Icon, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { Download, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { downloadCsv, type Cell } from '../lib/csv.ts';

export interface Column<T> {
  label: string;
  numeric?: boolean;
  /** On screen and on paper. */
  show: (row: T) => ReactNode;
  /** In the CSV (amounts as plain rupees). */
  csv: (row: T) => Cell;
}

/** One report as a table, the same columns on screen, in the CSV and on the printed page. */
export function ReportTable<T>({
  title,
  rows,
  columns,
  total,
  filename,
  empty,
  onPrint,
}: {
  title: string;
  rows: T[];
  columns: Column<T>[];
  /** A totals row under the table, one cell per column. */
  total?: ReactNode[];
  filename: string;
  empty: string;
  onPrint: (node: ReactNode) => void;
}) {
  const table = (
    <Table aria-label={title}>
      <THead>
        <Tr>
          {columns.map((c) => (
            <Th key={c.label} numeric={c.numeric ?? false}>
              {c.label}
            </Th>
          ))}
        </Tr>
      </THead>
      <TBody>
        {rows.map((row, i) => (
          <Tr key={i}>
            {columns.map((c) => (
              <Td key={c.label} numeric={c.numeric ?? false} className="whitespace-nowrap">
                {c.show(row)}
              </Td>
            ))}
          </Tr>
        ))}
        {total ? (
          <Tr className="border-t border-line-strong font-semibold">
            {total.map((cell, i) => (
              <Td key={i} numeric={columns[i]?.numeric ?? false}>
                {cell}
              </Td>
            ))}
          </Tr>
        ) : null}
      </TBody>
    </Table>
  );

  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length === 0}
            onClick={() => {
              downloadCsv(
                filename,
                columns.map((c) => c.label),
                rows.map((row) => columns.map((c) => c.csv(row))),
              );
            }}
          >
            <Icon icon={Download} size={16} />
            CSV
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length === 0}
            onClick={() => {
              onPrint(table);
            }}
          >
            <Icon icon={Printer} size={16} />
            Print / PDF
          </Button>
        </div>
      </div>
      {rows.length === 0 ? <p className="py-6 text-ink-2">{empty}</p> : table}
    </section>
  );
}
