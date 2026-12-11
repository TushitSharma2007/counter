import { Button, Icon, Table, TBody, Td, Th, THead, Tr } from '@repo/ui';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import type { ReactNode } from 'react';
import { downloadCsv } from '../lib/csv.ts';
import { downloadXlsx } from '../lib/xlsx.ts';
import { tableSheet, type TableSpec } from './sheet.ts';

export type { Column } from './sheet.ts';

/** One report as a table: the same columns on screen, on paper, in the CSV and in Excel. */
export function ReportTable<T>({
  spec,
  heading,
  range,
  onPrint,
}: {
  spec: TableSpec<T>;
  /** The business, then the outlet and dates: the top of printed pages and workbooks. */
  heading: string[];
  /** Appended to file names, e.g. "2026-12-01-to-2026-12-07". */
  range: string;
  onPrint: (node: ReactNode) => void;
}) {
  const { title, rows, columns, total } = spec;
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
            {total.show.map((cell, i) => (
              <Td key={i} numeric={columns[i]?.numeric ?? false}>
                {cell}
              </Td>
            ))}
          </Tr>
        ) : null}
      </TBody>
    </Table>
  );

  const note = spec.note ? <p className="text-sm text-ink-2">{spec.note}</p> : null;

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
              downloadXlsx(`${spec.file}-${range}.xlsx`, [tableSheet(spec, heading)]);
            }}
          >
            <Icon icon={FileSpreadsheet} size={16} />
            Excel
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={rows.length === 0}
            onClick={() => {
              downloadCsv(
                `${spec.file}-${range}.csv`,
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
              onPrint(
                <>
                  {table}
                  {note}
                </>,
              );
            }}
          >
            <Icon icon={Printer} size={16} />
            Print / PDF
          </Button>
        </div>
      </div>
      {rows.length === 0 ? <p className="py-6 text-ink-2">{spec.empty}</p> : table}
      {note}
    </section>
  );
}
