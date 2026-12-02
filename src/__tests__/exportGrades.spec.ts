import { describe, expect, it } from 'vitest';
import type { GradeItem } from '@/api/types';
import { buildGradesXlsxBytes } from '@/utils/exportGrades';

function parseZipStoreEntries(bytes: Uint8Array): Map<string, string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const decoder = new TextDecoder('utf-8');
  const entries = new Map<string, string>();
  let offset = 0;

  while (offset + 4 <= bytes.length && view.getUint32(offset, true) === 0x04034b50) {
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);
    const nameStart = offset + 30;
    const dataStart = nameStart + nameLen + extraLen;
    const name = decoder.decode(bytes.subarray(nameStart, nameStart + nameLen));
    const text = decoder.decode(bytes.subarray(dataStart, dataStart + compSize));
    entries.set(name, text);
    offset = dataStart + compSize;
  }

  return entries;
}

describe('buildGradesXlsxBytes', () => {
  it('generates a valid OOXML xlsx archive with escaped strings, numeric cells and evaluate mask', () => {
    const items: GradeItem[] = [
      {
        courseCode: '00123',
        courseName: 'C++ & <Algorithms>',
        termId: '2025-2026-1',
        credit: '4.0',
        score: '92',
        gpa: '4.2',
        gradeLevel: '优秀',
        courseNature: '必修',
        passStatus: '合格',
      },
      {
        courseCode: 'CS202',
        courseName: '计算机组成原理',
        termId: '2025-2026-1',
        credit: '3.5',
        score: '88',
        gpa: '3.8',
        passStatus: '请评教',
      },
    ];

    const bytes = buildGradesXlsxBytes({ items, locale: 'zh-cn' });

    // Local file header + End of central directory signatures
    expect(String.fromCharCode(bytes[0], bytes[1])).toBe('PK');
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
    const eocdOffset = bytes.length - 22;
    expect(bytes[eocdOffset]).toBe(0x50);
    expect(bytes[eocdOffset + 1]).toBe(0x4b);
    expect(bytes[eocdOffset + 2]).toBe(0x05);
    expect(bytes[eocdOffset + 3]).toBe(0x06);

    const entries = parseZipStoreEntries(bytes);
    expect([...entries.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
    ]);

    const workbookXml = entries.get('xl/workbook.xml') || '';
    expect(workbookXml).toContain('name="成绩单"');

    const sheetXml = entries.get('xl/worksheets/sheet1.xml') || '';
    expect(sheetXml).toContain('<mergeCell ref="A1:M1"/>');
    // Leading-zero course code preserved as inline string, not stripped as a number
    expect(sheetXml).toContain('<c r="B3" t="inlineStr"><is><t>00123</t></is></c>');
    // XML special characters escaped cleanly
    expect(sheetXml).toContain('C++ &amp; &lt;Algorithms&gt;');
    // Numeric credit, score, gpa encoded as numeric cells
    expect(sheetXml).toContain('<c r="D3"><v>4.0</v></c>');
    expect(sheetXml).toContain('<c r="E3"><v>92</v></c>');
    expect(sheetXml).toContain('<c r="G3"><v>4.2</v></c>');
    // Evaluate-pending score masked as em-dash
    expect(sheetXml).toContain('<c r="E4" t="inlineStr"><is><t>—</t></is></c>');
  });
});
