/**
 * Import orchestrator (blueprint §04). Every file is untrusted input: type is sniffed from bytes where
 * feasible, sizes are bounded before reading, one file is processed at a time, and a failed file never
 * stops the others. Nothing here executes or renders document content.
 */
import type { BankLine } from '../core/bankTypes';
import { newId } from '../core/ids';
import type { ImportProgress, Source, SourceKind } from '../core/types';
import { docxToLines, isDocxZip } from './docx';
import { checkBatch, extensionOf, ImportError, LIMITS, type ImportErrorCode } from './limits';
import { recognize, type OcrLangChoice } from './ocr';
import { extractPdf } from './pdf';
import { csvToLines, decodeText, normaliseNewlines, txtToLines } from './text';
import { decodeImageFile, renderImageToCanvas, sniffImage } from './image';

export { ImportError, LIMITS, checkBatch } from './limits';
export { parseDelimited, detectDelimiter, decodeText, csvToLines, txtToLines, mapCsvColumns } from './text';
export { docxToLines, docxXmlToLines, readDocxDocumentXml, isDocxZip } from './docx';
export { extractPdf, textFromPdfItems, isMeaningfulPdfText } from './pdf';
export { recognize, linesFromOcrResult, averageConfidence, ocrAssetsAvailable, ocrAssetBase } from './ocr';
export { decodeImage, decodeImageFile, renderImageToCanvas, sniffImage, canvasToBlob } from './image';
export type { OcrLangChoice } from './ocr';

export interface ImportedFile {
  source: Source;
  lines: BankLine[];
  /** OCR language data was downloaded for this import. */
  usedOcr: boolean;
}

export interface ImportFailure {
  filename: string;
  code: ImportErrorCode | 'cancelled';
  detail?: string;
}

export interface ImportBatchResult {
  files: ImportedFile[];
  errors: ImportFailure[];
  cancelled: boolean;
  /** Total characters extracted across files (after the 20,000 character cap per source). */
  characters: number;
}

export interface ImportOptions {
  ocrLang?: OcrLangChoice;
  signal?: AbortSignal;
  onProgress?: (progress: ImportProgress) => void;
  /** For tests: process bytes without browser File objects. */
  now?: () => number;
}

function extKind(name: string): SourceKind | null {
  switch (extensionOf(name)) {
    case 'txt':
    case 'text':
    case 'md':
      return 'txt';
    case 'csv':
    case 'tsv':
      return 'csv';
    case 'docx':
      return 'docx';
    case 'pdf':
      return 'pdf';
    case 'png':
    case 'jpg':
    case 'jpeg':
    case 'webp':
    case 'bmp':
      return 'image';
    default:
      return null;
  }
}

function capText(text: string): string {
  return text.length > LIMITS.maxChars ? text.slice(0, LIMITS.maxChars) : text;
}

export function isAbort(err: unknown): boolean {
  return (err as { name?: string } | null)?.name === 'AbortError';
}

async function readFileBytes(file: File, onProgress?: (fraction: number) => void): Promise<Uint8Array> {
  if (typeof file.arrayBuffer === 'function') {
    const buffer = await file.arrayBuffer();
    onProgress?.(1);
    return new Uint8Array(buffer);
  }
  // FileReader fallback for older browsers.
  return new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader();
    reader.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded / e.total);
    };
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(new ImportError('readFailed'));
    reader.readAsArrayBuffer(file);
  });
}

interface ParsedFile {
  kind: SourceKind;
  lines: BankLine[];
  usedOcr: boolean;
  warnings: string[];
}

async function parseBytes(bytes: Uint8Array, name: string, sourceId: string, opts: ImportOptions, report: (fraction: number, ocr?: boolean) => void): Promise<ParsedFile> {
  const declared = extKind(name);
  const zip = isDocxZip(bytes);
  const imageKind = sniffImage(bytes);
  const isPdfMagic = bytes.length > 4 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46; // %PDF

  // Real type first, extension second.
  if (isPdfMagic) return parsePdf(bytes, name, sourceId, opts, report);
  if (imageKind) return parseImage(bytes, imageKind, name, sourceId, opts, report);
  if (zip) {
    if (declared === 'docx' || declared === null) return parseDocx(bytes, name, sourceId);
    throw new ImportError('unsupported');
  }
  if (declared === 'txt' || declared === 'csv') {
    const text = decodeText(bytes);
    if (declared === 'csv') {
      const lines = csvToLines(text, sourceId, name);
      if (lines.length === 0) throw new ImportError('csvEmpty');
      return { kind: 'csv', lines, usedOcr: false, warnings: [] };
    }
    const lines = txtToLines(text, sourceId, name);
    return { kind: 'txt', lines, usedOcr: false, warnings: [] };
  }
  throw new ImportError('unsupported');
}

async function parseDocx(bytes: Uint8Array, name: string, sourceId: string): Promise<ParsedFile> {
  const lines = await docxToLines(bytes, sourceId, name);
  if (lines.length === 0) throw new ImportError('emptyExtraction');
  return { kind: 'docx', lines, usedOcr: false, warnings: [] };
}

async function parsePdf(bytes: Uint8Array, name: string, sourceId: string, opts: ImportOptions, report: (fraction: number, ocr?: boolean) => void): Promise<ParsedFile> {
  const result = await extractPdf(bytes, {
    sourceId,
    filename: name,
    ocrLang: opts.ocrLang ?? 'eng',
    ocr: async (canvas, langs, o) => {
      opts.onProgress?.({ stage: 'ocr', file: name, fileIndex: 0, fileCount: 0, fraction: o.onProgress ? 0 : 0, detail: 'pdf' });
      return recognize(canvas, langs, { signal: o.signal, onProgress: (f) => report(f, true) });
    },
    signal: opts.signal,
    onProgress: (f) => report(f),
  });
  if (result.lines.length === 0) throw new ImportError('pdfEmpty');
  const warnings = result.warnings;
  if (result.ocrPages.length > 0) warnings.push(`pdfOcrPages:${result.ocrPages.join(',')}`);
  return { kind: 'pdf', lines: result.lines, usedOcr: result.ocrPages.length > 0, warnings };
}

async function parseImage(bytes: Uint8Array, imageKind: string, name: string, sourceId: string, opts: ImportOptions, report: (fraction: number, ocr?: boolean) => void): Promise<ParsedFile> {
  const type = imageKind === 'png' ? 'image/png' : imageKind === 'webp' ? 'image/webp' : 'image/jpeg';
  const blob = new Blob([bytes as BlobPart], { type });
  const { source } = await decodeImageFile(blob);
  // Normalise to a bounded canvas before OCR (keeps memory predictable for phone photos).
  const canvas = renderImageToCanvas(source, { maxSide: 2400, maxPixels: LIMITS.maxImagePixels });
  if ('close' in source && typeof (source as ImageBitmap).close === 'function') (source as ImageBitmap).close();
  report(0, true);
  const result = await recognize(canvas, opts.ocrLang ?? 'eng', { signal: opts.signal, onProgress: (f) => report(f, true) });
  canvas.width = 0;
  canvas.height = 0;
  if (result.lines.length === 0) throw new ImportError('emptyExtraction');
  const lines: BankLine[] = result.lines.map((l, i) => ({ sourceId, filename: name, row: i + 1, text: l.text, confidence: l.confidence }));
  return { kind: 'image', lines, usedOcr: true, warnings: result.confidence < 75 ? ['ocrLowConfidence'] : [] };
}

/**
 * Import a batch of files. Each file becomes a Source plus bank lines; failures are reported per file.
 * Cancellation via `signal` stops after the current step and terminates the OCR worker.
 */
export async function importFiles(files: File[], opts: ImportOptions = {}): Promise<ImportBatchResult> {
  const result: ImportBatchResult = { files: [], errors: [], cancelled: false, characters: 0 };
  const check = checkBatch(files.map((f) => ({ name: f.name, size: f.size })));
  for (const r of check.rejected) result.errors.push({ filename: r.name, code: r.code });

  const count = check.accepted.length;
  for (let i = 0; i < count; i++) {
    const file = check.accepted[i] as File;
    if (opts.signal?.aborted) {
      result.cancelled = true;
      break;
    }
    const sourceId = newId('src');
    const report = (fraction: number, ocr = false) =>
      opts.onProgress?.({ stage: ocr ? 'ocr' : 'extracting', file: file.name, fileIndex: i + 1, fileCount: count, fraction });
    try {
      opts.onProgress?.({ stage: 'reading', file: file.name, fileIndex: i + 1, fileCount: count, fraction: 0 });
      const bytes = await readFileBytes(file, (f) => report(f));
      if (opts.signal?.aborted) {
        result.cancelled = true;
        break;
      }
      report(0);
      const parsed = await parseBytes(bytes, file.name, sourceId, opts, report);
      const extractedText = capText(parsed.lines.map((l) => l.text).join('\n'));
      result.characters += extractedText.length;
      const source: Source = { id: sourceId, kind: parsed.kind, filename: file.name, extractedText, warnings: parsed.warnings.slice(0, 20) };
      result.files.push({ source, lines: parsed.lines, usedOcr: parsed.usedOcr });
    } catch (err) {
      if (isAbort(err)) {
        result.cancelled = true;
        break;
      }
      if (err instanceof ImportError) {
        result.errors.push({ filename: file.name, code: err.code, detail: err.detail });
      } else {
        result.errors.push({ filename: file.name, code: 'readFailed', detail: err instanceof Error ? err.message : undefined });
      }
    }
  }
  opts.onProgress?.({ stage: 'done', fileIndex: count, fileCount: count, fraction: 1 });
  return result;
}

/** Import a single scan (camera capture or picked photo) with rotation, crop and OCR language. */
export async function importScan(blob: Blob, opts: { filename?: string; rotate?: 0 | 90 | 180 | 270; crop?: { x: number; y: number; width: number; height: number }; ocrLang?: OcrLangChoice; signal?: AbortSignal; onProgress?: (fraction: number) => void } = {}): Promise<{ source: Source; lines: BankLine[] }> {
  const filename = opts.filename ?? 'scan';
  const sourceId = newId('src');
  if (!sniffImage(new Uint8Array(await blob.slice(0, 16).arrayBuffer()))) throw new ImportError('imageInvalid');
  const { source: decoded } = await decodeImageFile(blob);
  const canvas = renderImageToCanvas(decoded, { rotate: opts.rotate ?? 0, crop: opts.crop, maxSide: 2400, maxPixels: LIMITS.maxImagePixels });
  if ('close' in decoded && typeof (decoded as ImageBitmap).close === 'function') (decoded as ImageBitmap).close();
  const ocr = await recognize(canvas, opts.ocrLang ?? 'eng', { signal: opts.signal, onProgress: opts.onProgress });
  canvas.width = 0;
  canvas.height = 0;
  if (ocr.lines.length === 0) throw new ImportError('ocrFailed');
  const cleanName = normaliseNewlines(filename).slice(0, 120);
  const lines: BankLine[] = ocr.lines.map((l, i) => ({ sourceId, filename: cleanName, row: i + 1, text: l.text, confidence: l.confidence }));
  const source: Source = { id: sourceId, kind: 'image', filename: cleanName, extractedText: capText(ocr.text), warnings: ocr.confidence < 75 ? ['ocrLowConfidence'] : [] };
  return { source, lines };
}
