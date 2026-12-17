/**
 * Import contract limits (blueprint §04 "Limits and feedback"). Keep these in one place so the UI hints and
 * the enforcement never drift apart.
 */
export const LIMITS = {
  maxFiles: 10,
  maxFileBytes: 15 * 1024 * 1024,
  maxTotalBytes: 40 * 1024 * 1024,
  maxPdfPages: 20,
  maxImagePixels: 12_000_000,
  maxTerms: 200,
  maxChars: 20_000,
  maxDocxXmlBytes: 30 * 1024 * 1024,
  maxCsvRows: 5000,
} as const;

export type ImportErrorCode =
  | 'fileTooLarge'
  | 'tooManyFiles'
  | 'totalTooLarge'
  | 'unsupported'
  | 'docxInvalid'
  | 'csvEmpty'
  | 'pdfEmpty'
  | 'pdfLocked'
  | 'imageInvalid'
  | 'imageTooLarge'
  | 'ocrUnavailable'
  | 'ocrFailed'
  | 'emptyExtraction'
  | 'readFailed';

/** Error with a stable code the UI maps to a translated message. */
export class ImportError extends Error {
  readonly code: ImportErrorCode;
  readonly detail?: string;
  constructor(code: ImportErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'ImportError';
    this.code = code;
    this.detail = detail;
  }
}

export interface FileLike {
  name: string;
  size: number;
}

export interface BatchCheck {
  accepted: FileLike[];
  rejected: { name: string; code: ImportErrorCode }[];
  totalTooLarge: boolean;
}

/** Check a batch against the per-file, per-batch and count limits before reading anything. */
export function checkBatch(files: FileLike[], currentCount = 0): BatchCheck {
  const accepted: FileLike[] = [];
  const rejected: { name: string; code: ImportErrorCode }[] = [];
  let total = 0;
  let slots = Math.max(0, LIMITS.maxFiles - currentCount);
  for (const file of files) {
    if (file.size > LIMITS.maxFileBytes) {
      rejected.push({ name: file.name, code: 'fileTooLarge' });
      continue;
    }
    if (slots <= 0) {
      rejected.push({ name: file.name, code: 'tooManyFiles' });
      continue;
    }
    if (total + file.size > LIMITS.maxTotalBytes) {
      rejected.push({ name: file.name, code: 'totalTooLarge' });
      continue;
    }
    total += file.size;
    slots--;
    accepted.push(file);
  }
  return { accepted, rejected, totalTooLarge: false };
}

export function extensionOf(name: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}
