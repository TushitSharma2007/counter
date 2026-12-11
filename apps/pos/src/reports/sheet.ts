// A report table described once: shown on screen, printed, and written to CSV and Excel.
import type { ReactNode } from 'react';
import type { Cell } from '../lib/csv.ts';
import type { XlsxSheet } from '../lib/xlsx.ts';

export interface Column<T> {
  label: string;
  numeric?: boolean;
  /** On screen and on paper. */
  show: (row: T) => ReactNode;
  /** In the CSV and the workbook (amounts as plain rupees, e.g. "149.00"). */
  csv: (row: T) => Cell;
}

export interface TableSpec<T> {
  title: string;
  /** File name stem, e.g. "sales-by-day". */
  file: string;
  empty: string;
  /** Something the table leaves out, said under it (and on paper). */
  note?: string;
  rows: T[];
  columns: Column<T>[];
  /** A totals row, one cell per column: as shown, and as written to files. */
  total?: { show: ReactNode[]; cells: Cell[] };
}

/** One table as a workbook sheet, headed by the business, the report and the dates. */
export function tableSheet<T>(spec: TableSpec<T>, heading: string[]): XlsxSheet {
  return {
    name: spec.title,
    title: heading.length > 0 ? [`${heading[0] ?? ''} · ${spec.title}`, ...heading.slice(1)] : [],
    header: spec.columns.map((c) => c.label),
    rows: spec.rows.map((row) => spec.columns.map((c) => c.csv(row))),
    formats: spec.columns.map((c) => (c.numeric ? 'money' : undefined)),
    ...(spec.total ? { total: spec.total.cells } : {}),
  };
}
