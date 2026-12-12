// The executive sales report (docs/PARITY_PLAN.md §6): the whole range on one page, as sections
// of label and amount. Shown on screen, printed, and written as the first sheet of the workbook.
import type { ReportExtras, SalesReport } from '@repo/db';
import { typeLabel } from '../kitchen/labels.ts';
import { rupees } from '../lib/csv.ts';
import type { XlsxSheet } from '../lib/xlsx.ts';

export interface ExecLine {
  label: string;
  /** An amount in paise, or a plain count. */
  paise?: number;
  count?: number;
  /** Text after the figure, e.g. "2 bills". */
  note?: string;
  /** Shown as money taken away (discounts, refunds). */
  minus?: boolean;
  /** A total line, set in bold. */
  strong?: boolean;
  /** Worth a second look (a cash shortage, drawers left open). */
  warn?: boolean;
}

export interface ExecSection {
  title: string;
  lines: ExecLine[];
}

const plural = (n: number, one: string, many = `${one}s`) => `${String(n)} ${n === 1 ? one : many}`;

export function executiveReport(r: SalesReport, x: ReportExtras | undefined): ExecSection[] {
  const s = r.summary;
  const sections: ExecSection[] = [
    {
      title: 'Sales',
      lines: [
        { label: 'Bills', count: s.bills },
        { label: 'At menu price', paise: s.itemTotalPaise },
        {
          label: 'Discounts',
          paise: s.discountPaise,
          minus: true,
          note: plural(s.discountedBills, 'bill'),
        },
        { label: 'Round off', paise: s.roundOffPaise },
        { label: 'Sales', paise: s.salesPaise, strong: true },
        { label: 'GST in that', paise: s.cgstPaise + s.sgstPaise },
        ...(s.platformSalesPaise > 0
          ? [
              {
                label: 'Through Zomato and Swiggy',
                paise: s.platformSalesPaise,
                note: 'they pay the GST',
              },
            ]
          : []),
        {
          label: 'Average bill',
          paise: s.bills > 0 ? Math.round(s.salesPaise / s.bills / 100) * 100 : 0,
        },
        { label: 'Voided', paise: s.voidPaise, note: plural(s.voids, 'bill'), warn: s.voids > 0 },
      ],
    },
  ];
  if (!x) return sections;

  const p = x.payments;
  sections.push({
    title: 'How bills were paid',
    lines: [
      { label: 'Cash', paise: p.cash },
      { label: 'UPI', paise: p.upi },
      { label: 'Card', paise: p.card },
      ...(p.online > 0 ? [{ label: 'Zomato and Swiggy (they pay later)', paise: p.online }] : []),
      ...(p.due > 0 ? [{ label: 'On due (to collect)', paise: p.due }] : []),
      ...(p.advance > 0 ? [{ label: 'From advances', paise: p.advance }] : []),
    ],
  });
  const rc = x.receipts;
  if (rc.duesPaise + rc.advancesPaise + rc.refundsPaise > 0) {
    sections.push({
      title: 'Received outside bills',
      lines: [
        { label: 'Dues paid back', paise: rc.duesPaise },
        { label: 'Advances taken', paise: rc.advancesPaise },
        ...(rc.refundsPaise > 0
          ? [{ label: 'Advances refunded', paise: rc.refundsPaise, minus: true }]
          : []),
      ],
    });
  }
  if (x.orderTypes.length > 0) {
    sections.push({
      title: 'Order types',
      lines: x.orderTypes.map((t) => ({
        label: typeLabel(t),
        paise: t.salesPaise,
        note: plural(t.bills, 'bill'),
      })),
    });
  }
  const d = x.drawers;
  if (d.closed + d.open > 0) {
    const diff = d.countedPaise - d.expectedPaise;
    sections.push({
      title: 'Cash in drawers',
      lines: [
        { label: 'Opening cash', paise: d.openingPaise },
        // Nothing to compare until a drawer has closed.
        ...(d.closed > 0
          ? [
              { label: 'Expected at close', paise: d.expectedPaise },
              { label: 'Counted at close', paise: d.countedPaise },
              {
                label: diff < 0 ? 'Short' : diff > 0 ? 'Over' : 'Difference',
                paise: Math.abs(diff),
                warn: diff !== 0,
                strong: true,
              },
            ]
          : []),
        ...(d.open > 0 ? [{ label: 'Drawers not closed', count: d.open, warn: true }] : []),
      ],
    });
  }
  const e = x.expenses;
  sections.push({
    title: 'Expenses',
    lines: [
      { label: 'All expenses', paise: e.totalPaise, strong: true },
      ...(e.fromDrawerPaise > 0 ? [{ label: 'Paid from drawers', paise: e.fromDrawerPaise }] : []),
      ...e.categories.slice(0, 5).map((c) => ({ label: c.category, paise: c.amountPaise })),
    ],
  });
  if (x.rewards.length > 0) {
    sections.push({
      title: 'Loyalty',
      lines: [
        {
          label: 'Free rewards given',
          count: x.rewards.reduce((n, r) => n + r.qty, 0),
        },
        {
          label: 'Their stock cost',
          paise: x.rewards.reduce((n, r) => n + r.costPaise, 0),
        },
      ],
    });
  }
  const taken = x.kotChanges.reduce((n, k) => n + k.qty, 0);
  if (x.kotChanges.length > 0) {
    sections.push({
      title: 'Kitchen',
      lines: [
        {
          label: 'Items taken off tickets',
          count: taken,
          note: plural(x.kotChanges.length, 'change'),
          warn: true,
        },
      ],
    });
  }
  return sections;
}

/** The executive report as the first sheet of a workbook. */
export function executiveSheet(sections: ExecSection[], heading: string[]): XlsxSheet {
  return {
    name: 'Summary',
    title: heading.length > 0 ? [`${heading[0] ?? ''} · Summary`, ...heading.slice(1)] : [],
    header: ['Section', 'Line', 'Amount', 'Note'],
    formats: [undefined, undefined, 'money', undefined],
    rows: sections.flatMap((section) =>
      section.lines.map((line) => [
        section.title,
        line.label,
        line.paise !== undefined ? rupees(line.minus ? -line.paise : line.paise) : line.count,
        line.note,
      ]),
    ),
  };
}
