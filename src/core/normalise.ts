/**
 * Text cleanup and heuristic bank building (blueprint §04 "Extraction heuristics").
 * These heuristics only ever produce a draft: every term stays editable and modes are suggestions.
 */
import { containsCjk } from './segment';
import type { BankLine } from './bankTypes';

export type { BankLine } from './bankTypes';

export const MAX_TERMS = 200;
export const LOW_CONFIDENCE = 75;

export interface BankCandidate {
  display: string;
  meaning?: string;
  line: BankLine;
}

export interface BankResult {
  candidates: BankCandidate[];
  /** Lines that look like running text (passage mode), in source order. */
  passageLines: BankLine[];
  stats: {
    totalLines: number;
    pairCount: number;
    singleTermCount: number;
    passageLineCount: number;
    removedDuplicates: number;
    capped: number;
  };
  suggestedMode: 'vocabulary' | 'passage';
}

const LIST_MARKER = /^\s*(?:[-–—•·‣▪◦*]\s+|\d{1,3}[.)、:：]\s*|[(（]\d{1,3}[)）]\s*|[①-⑳]\s*|\[\d{1,3}\]\s*)/u;
const TRAILING_DISPLAY = /[\s.;,:，。；：、]+$/u;
const TRAILING_MEANING = /[\s;；,，、]+$/u;
const TERMINAL_PUNCT = /[.!?。！？…]["'”’)\]]*$/u;
const PURE_SYMBOLS = /^[\p{P}\p{S}\p{Z}\s]+$/u;

export function stripListMarker(line: string): string {
  return line.replace(LIST_MARKER, '').trim();
}

/** Comparison key: NFC, case-insensitive, whitespace-collapsed. Display text is never modified by this. */
export function normaliseKey(text: string): string {
  return text.normalize('NFC').toLocaleLowerCase().replace(/\s+/gu, ' ').trim();
}

function scriptClass(text: string): 'cjk' | 'latin' | 'other' {
  const han = containsCjk(text);
  const latin = /[A-Za-z\u00C0-\u024F]/.test(text);
  if (han && !latin) return 'cjk';
  if (latin && !han) return 'latin';
  if (han && latin) {
    const cjkCount = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []).length;
    const latinCount = (text.match(/[A-Za-z\u00C0-\u024F]/g) ?? []).length;
    return cjkCount >= latinCount ? 'cjk' : 'latin';
  }
  return 'other';
}

/** Best-effort language code for a vocabulary item. Unknown scripts are kept as "und". */
export function suggestLanguage(text: string): string {
  const cls = scriptClass(text);
  if (cls === 'cjk') return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(text) ? 'ja' : 'zh-Hans';
  if (cls === 'latin') return 'en';
  if (/[\u0400-\u04FF]/.test(text)) return 'ru';
  if (/[\u0600-\u06FF]/.test(text)) return 'ar';
  if (/[\u0900-\u097F]/.test(text)) return 'hi';
  if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
  return 'und';
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/u).filter(Boolean).length;
}

function isTermCandidate(text: string): boolean {
  const t = text.trim();
  if (t.length < 1 || t.length > 60) return false;
  if (PURE_SYMBOLS.test(t)) return false;
  if (/[\r\n]/.test(t)) return false;
  const words = wordCount(t);
  if (words > 5) return false;
  return true;
}

function cleanDisplay(text: string): string {
  return text
    .replace(/^[\s"'“”‘’(\[]+|[\s"'“”‘’)\]]+$/gu, '')
    .replace(/\s+/gu, ' ')
    .replace(TRAILING_DISPLAY, '')
    .trim();
}

function cleanMeaning(text: string): string {
  return text.replace(/\s+/gu, ' ').replace(TRAILING_MEANING, '').trim();
}

function finishPair(displayRaw: string, meaningRaw?: string): { display: string; meaning?: string } | null {
  const display = cleanDisplay(displayRaw);
  if (!display || PURE_SYMBOLS.test(display)) return null;
  const meaning = meaningRaw ? cleanMeaning(meaningRaw) : '';
  return { display, meaning: meaning || undefined };
}

/**
 * Parse one line as "term" or "term + meaning".
 * Understands tabs, spaced dashes/arrows, em/en dashes, slash, colon and script-mixed comma pairs.
 */
export function parsePair(raw: string): { display: string; meaning?: string } | null {
  const line = stripListMarker(raw.replace(/\u00A0/g, ' '));
  if (!line || line.length > 240) return null;

  // 1. Tab-separated columns (tables, spreadsheets, CSV rows).
  const cells = line.split(/\t+/).map((c) => c.trim()).filter(Boolean);
  if (cells.length >= 2 && isTermCandidate(cells[0])) {
    const pair = finishPair(cells[0], cells.slice(1).join('; '));
    if (pair) return pair;
  }

  // 2. Explicit separators, most specific first.
  const separators: RegExp[] = [
    /\s+(?:—|–|--|→|=>|=)\s+/,
    /—|–/,
    /\s+\/\s+|\s+／\s+/,
    /\s+-\s+/,
    /\s*[:：]\s+/,
  ];
  for (const re of separators) {
    const match = re.exec(line);
    if (!match || match.index <= 0) continue;
    const left = line.slice(0, match.index).trim();
    const right = line.slice(match.index + match[0].length).trim();
    if (!right || right.length > 200) continue;
    if (!isTermCandidate(left)) continue;
    if (re.source.includes('[:：]') && wordCount(left) > 4) continue;
    const pair = finishPair(left, right);
    if (pair) return pair;
  }

  // 3. Attached separator between different scripts: "ambulance/救护车", "flood, 洪水".
  const mixed = /^([^/／,，;；]+?)\s*[/／,，;；]\s*(.+)$/u.exec(line);
  if (mixed) {
    const left = mixed[1].trim();
    const right = mixed[2].trim();
    const a = scriptClass(left);
    const b = scriptClass(right);
    if (left && right && a !== 'other' && b !== 'other' && a !== b && isTermCandidate(left) && right.length <= 60) {
      const pair = finishPair(left, right);
      if (pair) return pair;
    }
  }

  // 4. A plain term without a meaning.
  if (!isTermCandidate(line)) return null;
  const pair = finishPair(line);
  if (!pair) return null;
  if (TERMINAL_PUNCT.test(line) && wordCount(line) >= 3) return null; // reads like a sentence, not a term
  return pair;
}

/** True when a line reads like running text rather than a vocabulary entry. */
export function isSentenceLike(line: string): boolean {
  const t = line.trim();
  if (!t) return false;
  if (/\t/.test(t)) return false; // tab-separated columns are vocabulary pairs, not running text
  if (wordCount(t) > 6) return true;
  if (TERMINAL_PUNCT.test(t) && wordCount(t) >= 3) return true;
  // Chinese text has no spaces: sentence punctuation or a longer run of characters marks running text.
  return containsCjk(t) && (t.length >= 14 || /[，。！？；：]/u.test(t));
}

export interface BankOptions {
  /** Lines already known to be running text (passage mode) are passed through as-is. */
  forcePassage?: boolean;
}

/**
 * Build vocabulary candidates and passage lines from extracted lines.
 * Deduplicates case-insensitively, keeps multiword terms, never splits Chinese on spaces,
 * keeps the first display spelling and fills a missing meaning from a later duplicate.
 */
export function buildBank(lines: BankLine[]): BankResult {
  const candidates: BankCandidate[] = [];
  const passageLines: BankLine[] = [];
  const index = new Map<string, BankCandidate>();
  let pairCount = 0;
  let singleTermCount = 0;
  let removedDuplicates = 0;
  let capped = 0;

  for (const line of lines) {
    const raw = (line.text ?? '').replace(/\u00A0/g, ' ').trim();
    if (!raw) continue;

    if (line.forcePassage) {
      passageLines.push({ ...line, text: raw });
      continue;
    }
    const pair = parsePair(raw);
    // A line that reads like a sentence is only vocabulary when it carries an explicit meaning
    // ("term - meaning"); otherwise it joins the passage.
    if (!pair || (isSentenceLike(raw) && !pair.meaning)) {
      passageLines.push({ ...line, text: raw });
      continue;
    }
    const key = normaliseKey(pair.display);
    const existing = index.get(key);
    if (existing) {
      removedDuplicates++;
      if (!existing.meaning && pair.meaning) existing.meaning = pair.meaning;
      if (existing.line.confidence === undefined && line.confidence !== undefined) existing.line.confidence = line.confidence;
      continue;
    }
    if (candidates.length >= MAX_TERMS) {
      capped++;
      continue;
    }
    const candidate: BankCandidate = { display: pair.display, meaning: pair.meaning, line: { ...line, text: raw } };
    candidates.push(candidate);
    index.set(key, candidate);
    if (pair.meaning) pairCount++;
    else singleTermCount++;
  }

  const suggestedMode: 'vocabulary' | 'passage' =
    passageLines.length > candidates.length && passageLines.length > 0 ? 'passage' : 'vocabulary';

  return {
    candidates,
    passageLines,
    stats: {
      totalLines: lines.length,
      pairCount,
      singleTermCount,
      passageLineCount: passageLines.length,
      removedDuplicates,
      capped,
    },
    suggestedMode,
  };
}

/**
 * Turn running text into presentation-sized pieces. Keeps original wording; a paragraph without line
 * breaks becomes sentence cards, and a very long sentence is split at a clause boundary near the middle.
 */
export function splitPassage(text: string, maxWordsPerCard = 28): string[] {
  const out: string[] = [];
  for (const rawLine of text.replace(/\r\n?/g, '\n').split('\n')) {
    const line = rawLine.replace(/\u00A0/g, ' ').replace(/[ \t]+/g, ' ').trim();
    if (!line) continue;
    if (wordCount(line) <= maxWordsPerCard && !containsCjk(line) && !/[.!?。！？]\s+\S/.test(line)) {
      out.push(line);
      continue;
    }
    for (const sentence of splitSentences(line)) {
      out.push(...splitLongPiece(sentence, maxWordsPerCard));
    }
  }
  return out;
}

export function splitSentences(text: string): string[] {
  const pieces: string[] = [];
  let buffer = '';
  const chars = Array.from(text);
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    buffer += ch;
    const isEnd = '.!?。！？'.includes(ch);
    if (!isEnd) continue;
    let j = i + 1;
    while (j < chars.length && '"\')”’」』'.includes(chars[j])) {
      buffer += chars[j];
      j++;
    }
    const next = chars[j];
    if (next === undefined || /\s/.test(next) || containsCjk(next)) {
      const trimmed = buffer.trim();
      if (trimmed) pieces.push(trimmed);
      buffer = '';
    }
    i = j - 1;
  }
  const tail = buffer.trim();
  if (tail) pieces.push(tail);
  return pieces;
}

function splitLongPiece(sentence: string, maxWords: number): string[] {
  if (wordCount(sentence) <= maxWords) return [sentence];
  // Prefer semicolons/colons, then commas, choosing the boundary closest to the middle.
  for (const pattern of [/;\s+|；\s*/g, /,\s+|，\s*/g]) {
    const boundaries: number[] = [];
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(sentence)) !== null) boundaries.push(m.index + m[0].length);
    if (boundaries.length === 0) continue;
    const mid = sentence.length / 2;
    const best = boundaries.reduce((a, b) => (Math.abs(b - mid) < Math.abs(a - mid) ? b : a));
    const left = sentence.slice(0, best).trim();
    const right = sentence.slice(best).trim();
    if (wordCount(left) < 3 || wordCount(right) < 2) continue;
    return [...splitLongPiece(left, maxWords), ...splitLongPiece(right, maxWords)];
  }
  return [sentence];
}

/** Split raw text into trimmed non-empty lines with 1-based row numbers. */
export function toLines(text: string, sourceId: string, opts: { filename?: string; page?: number; rowStart?: number } = {}): BankLine[] {
  const rows = text.replace(/\r\n?/g, '\n').split('\n');
  const lines: BankLine[] = [];
  let row = opts.rowStart ?? 0;
  for (const r of rows) {
    row++;
    const trimmed = r.trim();
    if (!trimmed) continue;
    lines.push({ sourceId, filename: opts.filename, page: opts.page, row, text: trimmed });
  }
  return lines;
}
