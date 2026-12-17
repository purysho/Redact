import type { SourceRef } from './types';

/** One extracted line with provenance; the unit the bank builder works on. */
export interface BankLine {
  sourceId: string;
  filename?: string;
  page?: number;
  row?: number;
  text: string;
  /** OCR confidence 0–100 when available. */
  confidence?: number;
  /** Force this line into passage mode (e.g. table-of-contents lines or explicit passage text). */
  forcePassage?: boolean;
  ref?: SourceRef;
}
