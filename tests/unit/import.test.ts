import { describe, expect, it } from 'vitest';
import { zipSync, strToU8 } from 'fflate';
import {
  checkBatch,
  csvToLines,
  decodeText,
  detectDelimiter,
  docxToLines,
  docxXmlToLines,
  extractPdf,
  isMeaningfulPdfText,
  linesFromOcrResult,
  averageConfidence,
  mapCsvColumns,
  parseDelimited,
  readDocxDocumentXml,
  sniffImage,
  textFromPdfItems,
  txtToLines,
  LIMITS,
  ImportError,
} from '../../src/import';
import { buildBank } from '../../src/core/normalise';

const enc = (s: string) => new TextEncoder().encode(s);

function utf8Bytes(text: string, bom = false): Uint8Array {
  const body = enc(text);
  if (!bom) return body;
  const out = new Uint8Array(body.length + 3);
  out.set([0xef, 0xbb, 0xbf], 0);
  out.set(body, 3);
  return out;
}

function makeDocx(documentXml: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types></Types>'),
    'word/document.xml': strToU8(documentXml),
    ...extra,
  });
}

function makePdf(lines: string[]): Uint8Array {
  const stream = `BT /F1 16 Tf 72 720 Td 18 TL ${lines.map((l, i) => `${i === 0 ? '' : 'T* '}(${l.replace(/([()\\])/g, '\\$1')}) Tj`).join(' ')} ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return enc(pdf);
}

describe('text decoding', () => {
  it('decodes UTF-8 and strips a UTF-8 BOM', () => {
    expect(decodeText(utf8Bytes('ambulance\t救护车', true))).toBe('ambulance\t救护车');
    expect(decodeText(utf8Bytes('flood'))).toBe('flood');
  });

  it('decodes UTF-16 LE/BE with BOM', () => {
    const le = new Uint8Array(2 + '洪水'.length * 2);
    le.set([0xff, 0xfe], 0);
    [...'洪水'].forEach((ch, i) => {
      const code = ch.charCodeAt(0);
      le[2 + i * 2] = code & 0xff;
      le[3 + i * 2] = code >> 8;
    });
    expect(decodeText(le)).toBe('洪水');
  });

  it('splits text into lines with 1-based row numbers and no blank lines', () => {
    const lines = txtToLines('\uFEFFambulance\t救护车\r\n\r\nflood\t洪水\n', 's1', 'a.txt');
    expect(lines.map((l) => l.text)).toEqual(['ambulance\t救护车', 'flood\t洪水']);
    expect(lines.map((l) => l.row)).toEqual([1, 3]);
    expect(lines[0]).toMatchObject({ sourceId: 's1', filename: 'a.txt' });
  });
});

describe('CSV parsing', () => {
  it('handles quoted commas, escaped quotes and embedded newlines', () => {
    const rows = parseDelimited('term,meaning\n"ice cream, vanilla",冰淇淋\n"say ""hello""","问好"\n"line one\nline two",两行\n', ',');
    expect(rows).toEqual([
      ['term', 'meaning'],
      ['ice cream, vanilla', '冰淇淋'],
      ['say "hello"', '问好'],
      ['line one\nline two', '两行'],
    ]);
  });

  it('tolerates an unclosed quote without throwing', () => {
    const rows = parseDelimited('a,"b\nc,d', ',');
    expect(rows[0][0]).toBe('a');
    expect(rows.length).toBeGreaterThanOrEqual(1);
  });

  it('detects tab, comma and semicolon delimiters', () => {
    expect(detectDelimiter('a\tb\nc\td')).toBe('\t');
    expect(detectDelimiter('a,b\nc,d')).toBe(',');
    expect(detectDelimiter('a;b\nc;d')).toBe(';');
    expect(detectDelimiter('"a,b",c')).toBe(',');
  });

  it('maps headers to term and meaning columns', () => {
    const rows = [
      ['Word', 'Chinese', 'Example'],
      ['firefighter', '消防员', 'The firefighter is brave.'],
      ['flood', '洪水', 'The flood damaged the road.'],
    ];
    const mapping = mapCsvColumns(rows);
    expect(mapping).toMatchObject({ termCol: 0, meaningCol: 1, headerRow: true });
    const lines = csvToLines('\uFEFFWord,Chinese,Example\nfirefighter,消防员,The firefighter is brave.\nflood,洪水,The flood damaged the road.\n', 's1', 'words.csv');
    expect(lines).toEqual([
      { sourceId: 's1', filename: 'words.csv', row: 2, text: 'firefighter\t消防员' },
      { sourceId: 's1', filename: 'words.csv', row: 3, text: 'flood\t洪水' },
    ]);
  });

  it('reorders columns when the header is in another order', () => {
    const lines = csvToLines('Meaning,Term\n消防员,firefighter\n洪水,flood', 's1');
    expect(lines.map((l) => l.text)).toEqual(['firefighter\t消防员', 'flood\t洪水']);
  });

  it('works without a header row and keeps extra columns as a joined meaning', () => {
    const lines = csvToLines('firefighter,消防员\n"a ""quoted, term""",meaning', 's1');
    expect(lines.map((l) => l.text)).toEqual(['firefighter\t消防员', 'a "quoted, term"\tmeaning']);
    // A single-column file is read as plain terms.
    const single = csvToLines('ambulance\nfirefighter\n', 's1');
    expect(mapCsvColumns([['ambulance'], ['firefighter']]).meaningCol).toBe(-1);
    expect(single.map((l) => l.text)).toEqual(['ambulance', 'firefighter']);
  });

  it('feeds the bank builder into paired, deduplicated terms', () => {
    const lines = csvToLines('term,meaning\nfirefighter,消防员\nFlood,洪水\nAMULANCE,救护车\nflood,洪水\n', 's1');
    expect(buildBank(lines).candidates.map((c) => [c.display, c.meaning])).toEqual([
      ['firefighter', '消防员'],
      ['Flood', '洪水'],
      ['AMULANCE', '救护车'],
    ]);
  });
});

describe('DOCX extraction', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">
  <w:body>
    <w:p><w:r><w:t>Unit 3 Vocabulary</w:t></w:r></w:p>
    <w:tbl>
      <w:tr><w:tc><w:p><w:r><w:t>firefighter</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>消防员</w:t></w:r></w:p></w:tc></w:tr>
      <w:tr><w:tc><w:p><w:r><w:t>ambulance</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>救护车</w:t></w:r></w:p></w:tc></w:tr>
    </w:tbl>
    <w:p><w:r><w:t xml:space="preserve">The </w:t></w:r><w:r><w:t>flood</w:t></w:r><w:r><w:t xml:space="preserve"> damaged the road.</w:t></w:r></w:p>
  </w:body>
</w:document>`;

  it('keeps paragraphs and table rows in order with cell pairing as TAB', () => {
    const lines = docxXmlToLines(xml);
    expect(lines).toEqual(['Unit 3 Vocabulary', 'firefighter\t消防员', 'ambulance\t救护车', 'The flood damaged the road.']);
  });

  it('builds a bank from a DOCX table with the right term/meaning pairing', async () => {
    const bytes = makeDocx(xml);
    const lines = await docxToLines(bytes, 's1', 'unit3.docx');
    const bank = buildBank(lines);
    // The heading paragraph is a single word/term without a meaning; the table rows pair cleanly.
    expect(bank.candidates.map((c) => [c.display, c.meaning])).toEqual([
      ['Unit 3 Vocabulary', undefined],
      ['firefighter', '消防员'],
      ['ambulance', '救护车'],
    ]);
    expect(bank.passageLines.map((l) => l.text)).toEqual(['The flood damaged the road.']);
  });

  it('decodes entities, tabs, breaks, ignores deleted text and mc:Fallback duplicates', () => {
    const tricky = `<w:document><w:body>
      <w:p><w:r><w:t>A &amp; B &lt;3</w:t><w:tab/><w:t>tabbed</w:t></w:r></w:p>
      <w:p><w:r><w:t>first</w:t><w:br/><w:t>second</w:t></w:r></w:p>
      <w:p><w:del><w:r><w:delText>deleted</w:delText></w:r></w:del><w:r><w:t>kept</w:t></w:r></w:p>
      <mc:AlternateContent><mc:Choice><w:p><w:r><w:t>textbox</w:t></w:r></w:p></mc:Choice><mc:Fallback><w:p><w:r><w:t>textbox</w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>
      <w:p><w:r><w:instrText>HYPERLINK "http://example.com"</w:instrText></w:r><w:r><w:t>click here</w:t></w:r></w:p>
    </w:body></w:document>`;
    expect(docxXmlToLines(tricky)).toEqual(['A & B <3\ttabbed', 'first', 'second', 'kept', 'textbox', 'click here']);
  });

  it('rejects non-zip data and archives without word/document.xml', async () => {
    await expect(readDocxDocumentXml(enc('not a zip at all'))).rejects.toBeInstanceOf(ImportError);
    const noDoc = zipSync({ 'word/styles.xml': strToU8('<x/>') });
    await expect(docxToLines(noDoc, 's1')).rejects.toThrow(/docxInvalid/);
  });

  it('only inflates word/document.xml and ignores other parts', async () => {
    const bytes = makeDocx('<w:document><w:body><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:body></w:document>', {
      'word/vbaProject.bin': new Uint8Array([1, 2, 3, 4]),
      'word/media/image1.png': new Uint8Array(1000),
    });
    expect((await docxToLines(bytes, 's1')).map((l) => l.text)).toEqual(['ok']);
  });

  it('rejects an oversized document.xml (zip-bomb guard)', async () => {
    const huge = '<w:document>' + '<w:p><w:r><w:t>' + 'x'.repeat(LIMITS.maxDocxXmlBytes + 10) + '</w:t></w:r></w:p></w:document>';
    const bytes = makeDocx(huge);
    await expect(docxToLines(bytes, 's1')).rejects.toThrow(/docxInvalid|too large/);
  });
});

describe('PDF text helpers', () => {
  it('joins text items using EOL markers and collapses whitespace', () => {
    expect(
      textFromPdfItems([
        { str: 'The  ambulance' },
        { str: 'arrived', hasEOL: true },
        { str: ' quickly.' },
        { str: '', hasEOL: true },
      ]),
    ).toBe('The ambulance arrived\nquickly.');
  });

  it('treats short or symbol-only pages as not meaningful', () => {
    expect(isMeaningfulPdfText('12')).toBe(false);
    expect(isMeaningfulPdfText('   ...   ')).toBe(false);
    expect(isMeaningfulPdfText('The ambulance arrived quickly after the flood.')).toBe(true);
    expect(isMeaningfulPdfText('消防车很快就赶到了现场并开始救援')).toBe(true);
  });

  it('extracts real text from a PDF document with PDF.js and reports pages without text', async () => {
    const legacy = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdf = makePdf(['The ambulance arrived quickly after the flood.', 'Everyone in the village was safe.']);
    const result = await extractPdf(pdf, { sourceId: 's1', filename: 'story.pdf', pdfjsModule: legacy as unknown as typeof import('pdfjs-dist') });
    expect(result.pageCount).toBe(1);
    expect(result.pagesRead).toBe(1);
    expect(result.lines.map((l) => l.page)).toEqual([1, 1]);
    expect(result.lines.map((l) => l.text).join(' ')).toContain('ambulance arrived quickly');
    expect(result.lines.map((l) => l.text).join(' ')).toContain('Everyone in the village was safe');
  });

  it('reports a warning instead of crashing when a page has no extractable text and no browser canvas exists', async () => {
    const legacy = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const blank = makePdf(['1']);
    const result = await extractPdf(blank, { sourceId: 's1', pdfjsModule: legacy as unknown as typeof import('pdfjs-dist') });
    expect(result.lines).toEqual([]);
    expect(result.warnings).toEqual(['pdfPageWithoutText:1']);
  });

  it('rejects non-PDF data with a typed error', async () => {
    const legacy = await import('pdfjs-dist/legacy/build/pdf.mjs');
    await expect(extractPdf(enc('definitely not a pdf'), { sourceId: 's1', pdfjsModule: legacy as unknown as typeof import('pdfjs-dist') })).rejects.toMatchObject({ code: 'pdfEmpty' });
  });
});

describe('batch limits, image sniffing and OCR result handling', () => {
  it('rejects files over 15 MB, batches over 10 files and totals over 40 MB', () => {
    const big = [{ name: 'huge.pdf', size: LIMITS.maxFileBytes + 1 }];
    expect(checkBatch(big).rejected).toEqual([{ name: 'huge.pdf', code: 'fileTooLarge' }]);
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.txt`, size: 10 }));
    const res = checkBatch(many);
    expect(res.accepted.length).toBe(10);
    expect(res.rejected.map((r) => r.code)).toEqual(['tooManyFiles', 'tooManyFiles']);
    const heavy = Array.from({ length: 3 }, (_, i) => ({ name: `f${i}.pdf`, size: 14 * 1024 * 1024 }));
    const total = checkBatch(heavy);
    expect(total.accepted.length).toBe(2);
    expect(total.rejected).toEqual([{ name: 'f2.pdf', code: 'totalTooLarge' }]);
    // Existing files in the lesson count towards the 10-file limit.
    const used = checkBatch([{ name: 'a.txt', size: 10 }], 10);
    expect(used.rejected[0].code).toBe('tooManyFiles');
  });

  it('sniffs PNG, JPEG and WebP from magic bytes and rejects others', () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('png');
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('jpeg');
    expect(sniffImage(new TextEncoder().encode('RIFF\u0000\u0000\u0000\u0000WEBPVP8 '))).toBe('webp');
    expect(sniffImage(enc('GIF89a'))).toBeNull();
    expect(sniffImage(enc('%PDF-1.4'))).toBeNull();
  });

  it('flattens OCR blocks into lines with clamped confidence and falls back to plain text', () => {
    const structured = {
      confidence: 91,
      blocks: [
        { paragraphs: [{ lines: [{ text: '  firefighter   消防员 ', confidence: 62.4 }, { text: '', confidence: 10 }] }, { lines: [{ text: 'ambulance 救护车', confidence: 180 }] }] },
        { paragraphs: 'bad' },
      ],
    };
    expect(linesFromOcrResult(structured, 'ignored')).toEqual([
      { text: 'firefighter 消防员', confidence: 62 },
      { text: 'ambulance 救护车', confidence: 100 },
    ]);
    expect(linesFromOcrResult({ confidence: 88.6 }, 'one\n\ntwo ')).toEqual([
      { text: 'one', confidence: 89 },
      { text: 'two', confidence: 89 },
    ]);
    expect(linesFromOcrResult(null, '')).toEqual([]);
  });

  it('averages line confidence and handles no lines', () => {
    expect(averageConfidence([])).toBe(0);
    expect(averageConfidence([{ text: 'a', confidence: 60 }, { text: 'b', confidence: 81 }])).toBe(71);
  });
});
