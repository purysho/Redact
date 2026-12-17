/**
 * PDF import (blueprint §04): extract page text with PDF.js first, OCR only pages that lack meaningful text.
 * PDF.js is lazy-loaded and its worker is self-hosted. Documents are parsed as data only — no scripts,
 * no embedded file access, no external links are followed.
 */
import type { BankLine } from '../core/bankTypes';
import { ImportError, LIMITS } from './limits';
import type { OcrLangChoice, OcrResult } from './ocr';
import { loadPdfJs } from './runtime';

let workerConfigured = false;

function ensurePdfWorker(pdfjs: typeof import('pdfjs-dist')): void {
  if (workerConfigured) return;
  workerConfigured = true;
  try {
    if (typeof document !== 'undefined') {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('vendor/pdf.worker.min.mjs', document.baseURI).href;
    }
  } catch {
    /* server-side / test environments have no worker URL */
  }
}

export interface PdfOcrRunner {
  (image: HTMLCanvasElement | Blob, langs: OcrLangChoice, opts: { signal?: AbortSignal; onProgress?: (fraction: number) => void }): Promise<OcrResult>;
}

export interface PdfExtractOptions {
  sourceId: string;
  filename?: string;
  maxPages?: number;
  ocrLang?: OcrLangChoice;
  ocr?: PdfOcrRunner;
  /** Test hook: inject a PDF.js build (Node tests use the legacy build). */
  pdfjsModule?: typeof import('pdfjs-dist');
  signal?: AbortSignal;
  onProgress?: (pageFraction: number, page: number, pages: number) => void;
}

export interface PdfExtractResult {
  lines: BankLine[];
  pageCount: number;
  pagesRead: number;
  ocrPages: number[];
  warnings: string[];
}

interface TextItemLike {
  str?: unknown;
  hasEOL?: unknown;
}

/** Join PDF text items into lines: EOL markers break lines, everything else is spaced. */
export function textFromPdfItems(items: unknown[]): string {
  let out = '';
  for (const raw of items) {
    const item = raw as TextItemLike;
    if (typeof item?.str !== 'string') continue;
    out += item.str;
    out += item.hasEOL === true ? '\n' : ' ';
  }
  return out
    .split('\n')
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');
}

/** A page counts as text-bearing when it has enough letters/digits to be worth using instead of OCR. */
export function isMeaningfulPdfText(text: string): boolean {
  const count = (text.match(/[\p{L}\p{N}]/gu) ?? []).length;
  return count >= 16;
}

/** The subset of PDF.js's PDFPageProxy this module relies on (keeps the helper easy to test). */
export interface RenderablePdfPage {
  getViewport(params: { scale: number }): { width: number; height: number };
  render(params: Record<string, unknown>): { promise: Promise<void> };
  cleanup?(): void;
}

/** Render one PDF page to a canvas suitable for OCR (longest side about `targetSide` pixels). */
export async function renderPdfPageToCanvas(page: RenderablePdfPage, targetSide = 1800): Promise<HTMLCanvasElement> {
  const base = page.getViewport({ scale: 1 });
  const scale = Math.min(3, Math.max(1, targetSide / Math.max(base.width, base.height)));
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.floor(viewport.width));
  canvas.height = Math.max(1, Math.floor(viewport.height));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new ImportError('pdfEmpty', 'no 2d context');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  return canvas;
}

export async function extractPdf(bytes: Uint8Array, opts: PdfExtractOptions): Promise<PdfExtractResult> {
  const maxPages = opts.maxPages ?? LIMITS.maxPdfPages;
  let pdfjs: typeof import('pdfjs-dist');
  try {
    pdfjs = opts.pdfjsModule ?? (await loadPdfJs());
  } catch (err) {
    throw new ImportError('readFailed', err instanceof Error ? err.message : 'PDF.js unavailable');
  }
  ensurePdfWorker(pdfjs);

  // Give PDF.js its own copy of the bytes: it transfers the buffer to its worker.
  const data = bytes.slice();
  let doc: Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;
  let destroyTask: () => Promise<void> = async () => undefined;
  try {
    const loadingTask = pdfjs.getDocument({ data, useSystemFonts: false, disableFontFace: true, verbosity: 0 });
    destroyTask = () => loadingTask.destroy();
    doc = await loadingTask.promise;
  } catch (err) {
    const name = (err as { name?: string } | null)?.name ?? '';
    if (name === 'PasswordException') throw new ImportError('pdfLocked');
    throw new ImportError('pdfEmpty', err instanceof Error ? err.message : 'cannot open PDF');
  }

  const lines: BankLine[] = [];
  const warnings: string[] = [];
  const ocrPages: number[] = [];
  const pageCount = doc.numPages;
  const pagesRead = Math.min(pageCount, maxPages);
  if (pageCount > maxPages) warnings.push(`pdfPageLimit:${pageCount}`);

  try {
    for (let pageNumber = 1; pageNumber <= pagesRead; pageNumber++) {
      if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      opts.onProgress?.(0, pageNumber, pagesRead);
      const page = await doc.getPage(pageNumber);
      let text = '';
      try {
        const content = await page.getTextContent();
        text = textFromPdfItems(content.items as unknown[]);
      } catch {
        text = '';
      }
      if (isMeaningfulPdfText(text)) {
        text.split('\n').forEach((line, i) => lines.push({ sourceId: opts.sourceId, filename: opts.filename, page: pageNumber, row: i + 1, text: line }));
      } else if (opts.ocr && typeof document !== 'undefined') {
        // Scanned page: render it and run OCR.
        try {
          const canvas = await renderPdfPageToCanvas(page as unknown as RenderablePdfPage);
          opts.onProgress?.(0.1, pageNumber, pagesRead);
          const result = await opts.ocr(canvas, opts.ocrLang ?? 'eng', {
            signal: opts.signal,
            onProgress: (f) => opts.onProgress?.(0.1 + f * 0.9, pageNumber, pagesRead),
          });
          canvas.width = 0;
          canvas.height = 0;
          ocrPages.push(pageNumber);
          if (result.lines.length > 0) {
            result.lines.forEach((line, i) => lines.push({ sourceId: opts.sourceId, filename: opts.filename, page: pageNumber, row: i + 1, text: line.text, confidence: line.confidence }));
          }
        } catch (err) {
          if ((err as { name?: string })?.name === 'AbortError') throw err;
          const code = err instanceof ImportError ? err.code : 'ocrFailed';
          if (code === 'ocrUnavailable') throw err;
          warnings.push(`pdfPageOcrFailed:${pageNumber}`);
        }
      } else {
        warnings.push(`pdfPageWithoutText:${pageNumber}`);
      }
      page.cleanup();
      opts.onProgress?.(1, pageNumber, pagesRead);
    }
  } finally {
    try {
      await destroyTask();
    } catch {
      /* ignore */
    }
  }
  return { lines, pageCount, pagesRead, ocrPages, warnings };
}
