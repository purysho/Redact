/**
 * Local OCR through Tesseract.js (blueprint §04). Runtime script, core wasm and language data are
 * self-hosted under `ocr/` (copied at build time by scripts/copy-ocr-assets.mjs), so scanning works
 * offline once cached. Language data is downloaded lazily on first use.
 */
import { ImportError } from './limits';
import { loadTesseract } from './runtime';

export interface OcrLine {
  text: string;
  confidence: number;
}

export interface OcrResult {
  text: string;
  lines: OcrLine[];
  confidence: number;
}

export interface OcrOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
  onStatus?: (status: string) => void;
}

/** Languages the UI can request, mapped to Tesseract language codes. */
export type OcrLangChoice = 'eng' | 'eng+chi_sim';

export function ocrAssetBase(): string {
  const base = typeof document !== 'undefined' ? document.baseURI : 'http://localhost/';
  return new URL('ocr/', base).href;
}

let available: Promise<boolean> | null = null;

/** Check once whether the self-hosted OCR runtime is present. */
export function ocrAssetsAvailable(): Promise<boolean> {
  if (!available) {
    available = (async () => {
      try {
        const res = await fetch(ocrAssetBase() + 'worker.min.js', { method: 'GET', cache: 'force-cache' });
        return res.ok;
      } catch {
        return false;
      }
    })();
  }
  return available;
}

function clampConfidence(value: unknown): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Flatten Tesseract's structured result into lines with confidence. Falls back to plain text lines when
 * block data is unavailable. Never fabricates text: empty OCR output returns an empty list.
 */
export function linesFromOcrResult(data: unknown, text: string): OcrLine[] {
  const lines: OcrLine[] = [];
  const root = data as { blocks?: unknown; confidence?: unknown } | null;
  const blocks = Array.isArray(root?.blocks) ? (root!.blocks as unknown[]) : [];
  for (const block of blocks) {
    const paragraphs = (block as { paragraphs?: unknown[] })?.paragraphs;
    if (!Array.isArray(paragraphs)) continue;
    for (const paragraph of paragraphs) {
      const paraLines = (paragraph as { lines?: unknown[] })?.lines;
      if (!Array.isArray(paraLines)) continue;
      for (const line of paraLines) {
        const l = line as { text?: unknown; confidence?: unknown };
        const t = String(l?.text ?? '').replace(/\s+/g, ' ').trim();
        if (t) lines.push({ text: t, confidence: clampConfidence(l?.confidence) });
      }
    }
  }
  if (lines.length > 0) return lines;
  const pageConfidence = clampConfidence(root?.confidence);
  return String(text ?? '')
    .split(/\r?\n/)
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((t) => ({ text: t, confidence: pageConfidence }));
}

/** Average confidence of lines that carry text (0 when there are none). */
export function averageConfidence(lines: OcrLine[]): number {
  if (lines.length === 0) return 0;
  return Math.round(lines.reduce((sum, l) => sum + l.confidence, 0) / lines.length);
}

interface TesseractWorker {
  recognize(image: unknown, options?: Record<string, unknown>, output?: Record<string, unknown>): Promise<{ data: { text?: string; confidence?: number; blocks?: unknown } }>;
  terminate(): Promise<unknown>;
}

let queue: Promise<unknown> = Promise.resolve();

function serialise<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

/** Run OCR on a canvas or image blob with the self-hosted runtime. One worker at a time. */
export async function recognize(image: HTMLCanvasElement | Blob, langs: OcrLangChoice, opts: OcrOptions = {}): Promise<OcrResult> {
  if (!(await ocrAssetsAvailable())) throw new ImportError('ocrUnavailable');
  if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');

  return serialise(async () => {
    if (opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    let worker: TesseractWorker | null = null;
    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      void worker?.terminate().catch(() => undefined);
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const tesseract = await loadTesseract();
      const base = ocrAssetBase();
      worker = (await tesseract.createWorker(langs, 1, {
        workerPath: base + 'worker.min.js',
        corePath: base + 'core',
        langPath: base + 'lang',
        gzip: true,
        logger: (m: { status?: string; progress?: number }) => {
          if (opts.onProgress && typeof m.progress === 'number') opts.onProgress(Math.max(0, Math.min(1, m.progress)));
          if (opts.onStatus && m.status) opts.onStatus(m.status);
        },
        errorHandler: () => undefined,
      })) as unknown as TesseractWorker;
      if (cancelled || opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const { data } = await worker.recognize(image, {}, { text: true, blocks: true });
      if (cancelled || opts.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      const text = typeof data.text === 'string' ? data.text : '';
      const lines = linesFromOcrResult(data, text);
      return { text: lines.map((l) => l.text).join('\n'), lines, confidence: averageConfidence(lines) };
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') throw err;
      if (err instanceof ImportError) throw err;
      throw new ImportError('ocrFailed', err instanceof Error ? err.message : 'OCR failed');
    } finally {
      opts.signal?.removeEventListener('abort', onAbort);
      if (worker) {
        try {
          await worker.terminate();
        } catch {
          /* already terminated on cancel */
        }
      }
    }
  });
}
