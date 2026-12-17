/**
 * Plain text and CSV reading (blueprint §04 "Import contract").
 *  - TXT: UTF-8 with BOM handling (UTF-16 BOMs are honoured too)
 *  - CSV: quoted fields, escaped quotes, embedded newlines, header mapping
 */
import type { BankLine } from '../core/bankTypes';
import { LIMITS } from './limits';

/** Decode bytes to text, honouring UTF-8, UTF-16LE/BE byte-order marks. */
export function decodeText(buffer: ArrayBuffer | Uint8Array): string {
  const bytes = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  const text = new TextDecoder('utf-8').decode(bytes);
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

/** Normalise line endings and strip any lingering BOM at the start of the text. */
export function normaliseNewlines(text: string): string {
  return text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

/** Detect the delimiter from the first non-empty line (tab beats comma; semicolons only when no commas). */
export function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim().length > 0) ?? '';
  // Delimiters inside quotes should not count.
  const stripped = firstLine.replace(/"[^"]*"/g, '""');
  const tabs = (stripped.match(/\t/g) ?? []).length;
  const commas = (stripped.match(/,/g) ?? []).length;
  const semis = (stripped.match(/;/g) ?? []).length;
  if (tabs > 0 && tabs >= commas) return '\t';
  if (commas > 0) return ',';
  if (semis > 0) return ';';
  return ',';
}

/**
 * RFC 4180-style CSV parser: quoted fields, doubled quotes, embedded commas and newlines.
 * Unclosed quotes are tolerated (the rest of the text becomes one field) so a malformed file never crashes.
 */
export function parseDelimited(text: string, delimiter: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < src.length) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += ch;
      i++;
      continue;
    }
    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i++;
      continue;
    }
    if (ch === delimiter) {
      pushField();
      i++;
      continue;
    }
    if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      pushRow();
      i++;
      continue;
    }
    field += ch;
    i++;
  }
  if (field.length > 0 || row.length > 0) pushRow();
  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

const TERM_HEADERS = new Set(['term', 'word', 'english', 'vocabulary', 'vocab', 'phrase', '单词', '词', '词汇', '英文', '词语', '生词']);
const MEANING_HEADERS = new Set(['meaning', 'definition', 'translation', 'chinese', 'hint', '中文', '释义', '翻译', '意思', '含义', '解释']);

export interface CsvMapping {
  rows: string[][];
  termCol: number;
  meaningCol: number;
  /** True when column positions came from a header row that should not be read as data. */
  headerRow: boolean;
}

/** Decide which columns hold the term and the meaning, with simple header mapping. */
export function mapCsvColumns(rows: string[][]): CsvMapping {
  const fallback: CsvMapping = { rows, termCol: 0, meaningCol: rows.some((r) => r.length > 1) ? 1 : -1, headerRow: false };
  if (rows.length === 0) return fallback;
  const header = rows[0].map((c) => c.trim().toLowerCase().replace(/^\uFEFF/, ''));
  const termCol = header.findIndex((h) => TERM_HEADERS.has(h));
  const meaningCol = header.findIndex((h) => MEANING_HEADERS.has(h));
  if (termCol >= 0 && meaningCol >= 0 && termCol !== meaningCol) {
    return { rows: rows.slice(1), termCol, meaningCol, headerRow: true };
  }
  // A header cell like "term" alone still tells us the first column is the term.
  if (termCol >= 0 && rows.length > 1 && rows[1].length > termCol) {
    return { rows: rows.slice(1), termCol, meaningCol: rows[1].length > 1 ? (meaningCol >= 0 && meaningCol !== termCol ? meaningCol : termCol === 0 ? 1 : 0) : -1, headerRow: true };
  }
  return fallback;
}

/** CSV text → bank lines as "term\tmeaning" (row numbers preserved for provenance). */
export function csvToLines(text: string, sourceId: string, filename?: string): BankLine[] {
  const normalised = text.replace(/^\uFEFF/, '');
  const rows = parseDelimited(normalised, detectDelimiter(normalised)).slice(0, LIMITS.maxCsvRows + 1);
  const mapping = mapCsvColumns(rows);
  const lines: BankLine[] = [];
  mapping.rows.slice(0, LIMITS.maxCsvRows).forEach((row, index) => {
    const term = (row[mapping.termCol] ?? '').replace(/\s+/g, ' ').trim();
    const meaning = mapping.meaningCol >= 0 ? (row[mapping.meaningCol] ?? '').replace(/\s+/g, ' ').trim() : '';
    if (!term) return;
    const rest = mapping.meaningCol >= 0 ? '' : row.slice(1).map((c) => c.trim()).filter(Boolean).join('; ');
    const textLine = meaning ? `${term}\t${meaning}` : rest ? `${term}\t${rest}` : term;
    lines.push({ sourceId, filename, row: index + 1 + (mapping.headerRow ? 1 : 0), text: textLine });
  });
  return lines;
}

/** Plain text → bank lines. */
export function txtToLines(text: string, sourceId: string, filename?: string): BankLine[] {
  const rows = normaliseNewlines(text).split('\n');
  const lines: BankLine[] = [];
  rows.forEach((raw, i) => {
    const trimmed = raw.replace(/\u00A0/g, ' ').trimEnd();
    if (!trimmed.trim()) return;
    lines.push({ sourceId, filename, row: i + 1, text: trimmed });
  });
  return lines;
}
