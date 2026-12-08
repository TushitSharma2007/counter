import { describe, expect, it } from 'vitest';
import { buildXlsx, columnName, sheetNames } from './xlsx.ts';
import { crc32 } from './zip.ts';

/** Reads the files out of a stored (uncompressed) ZIP, checking each CRC. */
function unzip(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const files = new Map<string, string>();
  const decoder = new TextDecoder();
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const crc = view.getUint32(at + 14, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const name = decoder.decode(bytes.subarray(at + 30, at + 30 + nameLength));
    const data = bytes.subarray(at + 30 + nameLength, at + 30 + nameLength + size);
    expect(crc32(data)).toBe(crc);
    files.set(name, decoder.decode(data));
    at += 30 + nameLength + size;
  }
  expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
  expect(view.getUint16(bytes.length - 12, true)).toBe(files.size);
  return files;
}

describe('crc32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });
});

describe('columnName', () => {
  it('counts like Excel', () => {
    expect([0, 25, 26, 51, 52, 701, 702].map(columnName)).toEqual([
      'A',
      'Z',
      'AA',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });
});

describe('sheetNames', () => {
  it('drops forbidden characters, shortens and keeps names apart', () => {
    expect(
      sheetNames([
        'Sales by day',
        'GST: by rate',
        'A very long report name that goes on',
        'sales BY day',
      ]),
    ).toEqual([
      'Sales by day',
      'GST  by rate',
      'A very long report name that go',
      'sales BY day 2',
    ]);
  });
});

describe('buildXlsx', () => {
  const files = unzip(
    buildXlsx([
      {
        name: 'Items',
        title: ['Demo Coffee Co. · Sales by item', 'Arera Colony · 1 Dec – 7 Dec 2026'],
        header: ['Item', 'Qty', 'Net sales'],
        formats: [undefined, undefined, 'money'],
        rows: [
          ['Masala Chai & Puff <combo>', 12, '588.00'],
          ['Cold Coffee', 3, '447.50'],
        ],
        total: ['Total', 15, '1035.50'],
      },
      { name: 'Hours', header: ['Hour', 'Bills'], rows: [] },
    ]),
  );

  it('has the parts Excel needs', () => {
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/worksheets/sheet2.xml',
    ]);
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Items" sheetId="1" r:id="rId1"/>');
    expect(files.get('xl/workbook.xml')).toContain('<sheet name="Hours" sheetId="2" r:id="rId2"/>');
  });

  it('writes titles, a bold header, numbers as numbers and amounts with two decimals', () => {
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain(
      '<c r="A1" s="4" t="inlineStr"><is><t xml:space="preserve">Demo Coffee Co. · Sales by item</t></is></c>',
    );
    // Two title lines, a blank line, then the header on row 4, frozen below it.
    expect(sheet).toContain(
      '<c r="A4" s="1" t="inlineStr"><is><t xml:space="preserve">Item</t></is></c>',
    );
    expect(sheet).toContain('<pane ySplit="4" topLeftCell="A5"');
    expect(sheet).toContain('<t xml:space="preserve">Masala Chai &amp; Puff &lt;combo&gt;</t>');
    expect(sheet).toContain('<c r="B5"><v>12</v></c>');
    expect(sheet).toContain('<c r="C5" s="2"><v>588</v></c>');
    expect(sheet).toContain('<c r="C7" s="3"><v>1035.5</v></c>');
  });
});

describe('money columns', () => {
  it('keep counts given as numbers plain', () => {
    const files = unzip(
      buildXlsx([
        {
          name: 'Days',
          header: ['Bills', 'Sales'],
          formats: ['money', 'money'],
          rows: [[3, '447.00']],
        },
      ]),
    );
    const sheet = files.get('xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain('<c r="A2"><v>3</v></c>');
    expect(sheet).toContain('<c r="B2" s="2"><v>447</v></c>');
  });
});
