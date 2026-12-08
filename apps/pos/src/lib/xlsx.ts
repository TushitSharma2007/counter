// Excel workbooks (.xlsx) for reports, written by hand: a few XML files in a ZIP. Numbers stay
// numbers (so Excel can add them up), amounts in rupees get a #,##0.00 format, the header row is
// bold and frozen, and columns are sized to fit.
import { zip } from './zip.ts';

export type XlsxCell = string | number | null | undefined;
/** 'money': rupee amounts given as text ("149.00") become numbers shown with two decimals. */
export type XlsxFormat = 'money' | 'text' | undefined;

export interface XlsxSheet {
  name: string;
  /** Lines above the table, e.g. the business, the report and the dates. */
  title?: string[];
  header: string[];
  rows: XlsxCell[][];
  formats?: XlsxFormat[];
  /** A totals row, set in bold. */
  total?: XlsxCell[];
}

const STYLE = { plain: 0, bold: 1, money: 2, boldMoney: 3, title: 4 } as const;

const escape = (text: string) =>
  text
    // XML 1.0 has no place for most control characters.
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** 0 -> A, 25 -> Z, 26 -> AA. */
export function columnName(index: number): string {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const r = (n - 1) % 26;
    name = String.fromCharCode(65 + r) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** Sheet names: at most 31 characters, none of []:*?/\, and different from each other. */
export function sheetNames(names: string[]): string[] {
  const used = new Set<string>();
  return names.map((raw) => {
    const base =
      raw
        .replace(/[[\]:*?/\\]/g, ' ')
        .trim()
        .slice(0, 31) || 'Sheet';
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) {
      const suffix = ` ${String(i)}`;
      name = base.slice(0, 31 - suffix.length) + suffix;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

function cell(ref: string, value: XlsxCell, style: number): string {
  if (value === null || value === undefined || value === '') {
    return style === 0 ? '' : `<c r="${ref}" s="${String(style)}"/>`;
  }
  const s = style === 0 ? '' : ` s="${String(style)}"`;
  if (typeof value === 'number') {
    return Number.isFinite(value) ? `<c r="${ref}"${s}><v>${String(value)}</v></c>` : '';
  }
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}

/** A rupee amount as typed in a CSV ("149.00") becomes the number 149. */
function asValue(value: XlsxCell, format: XlsxFormat): XlsxCell {
  if (format === 'money' && typeof value === 'string' && /^-?\d+(\.\d+)?$/.test(value)) {
    return Number(value);
  }
  return value;
}

function sheetXml(sheet: XlsxSheet): string {
  const formats = sheet.formats ?? [];
  const width = Math.max(sheet.header.length, ...sheet.rows.map((r) => r.length));
  const titleRows = sheet.title ?? [];
  const headerAt = titleRows.length > 0 ? titleRows.length + 1 : 0; // a blank line after titles
  const rows: string[] = [];

  titleRows.forEach((text, i) => {
    rows.push(
      `<row r="${String(i + 1)}">${cell(`A${String(i + 1)}`, text, i === 0 ? STYLE.title : STYLE.plain)}</row>`,
    );
  });
  const line = (index: number, values: XlsxCell[], bold: boolean) => {
    const r = headerAt + index + 1;
    const cells = values.map((v, c) => {
      // Amounts come in as rupee text ("149.00"); counts come in as numbers and stay plain.
      const money = formats[c] === 'money' && typeof v === 'string';
      const value = asValue(v, formats[c]);
      const style =
        typeof value === 'number' && money
          ? bold
            ? STYLE.boldMoney
            : STYLE.money
          : bold
            ? STYLE.bold
            : STYLE.plain;
      return cell(`${columnName(c)}${String(r)}`, value, style);
    });
    rows.push(`<row r="${String(r)}">${cells.join('')}</row>`);
  };
  line(0, sheet.header, true);
  sheet.rows.forEach((row, i) => {
    line(i + 1, row, false);
  });
  if (sheet.total) line(sheet.rows.length + 1, sheet.total, true);

  // Widths from the longest value in each column (titles don't count: they spill over).
  const all = [sheet.header, ...sheet.rows, ...(sheet.total ? [sheet.total] : [])];
  const cols = Array.from({ length: width }, (_, c) => {
    const longest = Math.max(
      ...all.map((r) => {
        const v = r[c];
        return v === null || v === undefined ? 0 : String(v).length;
      }),
    );
    const w = Math.min(60, Math.max(8, longest + 2));
    return `<col min="${String(c + 1)}" max="${String(c + 1)}" width="${String(w)}" customWidth="1"/>`;
  }).join('');
  const frozen = headerAt + 1;

  return (
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
    `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${String(frozen)}" topLeftCell="A${String(frozen + 1)}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
    (width > 0 ? `<cols>${cols}</cols>` : '') +
    `<sheetData>${rows.join('')}</sheetData>` +
    `</worksheet>`
  );
}

const STYLES =
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
  `<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">` +
  `<fonts count="3"><font><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="11"/><name val="Calibri"/></font>` +
  `<font><b/><sz val="14"/><name val="Calibri"/></font></fonts>` +
  `<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>` +
  `<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>` +
  `<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>` +
  `<cellXfs count="5">` +
  `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>` +
  `<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>` +
  `<xf numFmtId="4" fontId="1" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyFont="1"/>` +
  `<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>` +
  `</cellXfs>` +
  `<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>` +
  `</styleSheet>`;

/** The bytes of an .xlsx file with one sheet per table. */
export function buildXlsx(sheets: XlsxSheet[]): Uint8Array {
  const encoder = new TextEncoder();
  const file = (name: string, text: string) => ({ name, data: encoder.encode(text) });
  const names = sheetNames(sheets.map((s) => s.name));
  const list = sheets.length > 0 ? sheets : [{ name: 'Sheet', header: [], rows: [] }];

  return zip([
    file(
      '[Content_Types].xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">` +
        `<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>` +
        `<Default Extension="xml" ContentType="application/xml"/>` +
        `<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>` +
        list
          .map(
            (_, i) =>
              `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join('') +
        `</Types>`,
    ),
    file(
      '_rels/.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>` +
        `</Relationships>`,
    ),
    file(
      'xl/workbook.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">` +
        `<sheets>` +
        list
          .map(
            (_, i) =>
              `<sheet name="${escape(names[i] ?? `Sheet ${String(i + 1)}`)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`,
          )
          .join('') +
        `</sheets></workbook>`,
    ),
    file(
      'xl/_rels/workbook.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
        list
          .map(
            (_, i) =>
              `<Relationship Id="rId${String(i + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${String(list.length + 1)}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
        `</Relationships>`,
    ),
    file('xl/styles.xml', STYLES),
    ...list.map((sheet, i) => file(`xl/worksheets/sheet${String(i + 1)}.xml`, sheetXml(sheet))),
  ]);
}

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export function downloadXlsx(filename: string, sheets: XlsxSheet[]): void {
  const bytes = buildXlsx(sheets);
  const url = URL.createObjectURL(new Blob([bytes.slice().buffer], { type: XLSX_TYPE }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1_000);
}
