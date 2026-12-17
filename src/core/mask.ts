/**
 * Deterministic mask engine (blueprint §06).
 *
 * The original text is immutable. A mask is a validated, non-overlapping UTF-16 range aligned to grapheme
 * boundaries. Rendering turns text + masks into plain runs and mask runs, so the original string is never
 * modified or destructively replaced.
 */
import { hashString } from './ids';
import { findOccurrences, graphemes, isGraphemeBoundary, type TextRange } from './segment';

export interface Mask {
  /** Stable id. Progressive masks use "p<tokenIndex>", cloze masks use "t:<termId>:<occurrence>". */
  id: string;
  start: number;
  end: number;
  termId?: string;
  /** Exact surface text at [start, end). */
  target?: string;
}

export type RevealStatus = Record<string, 'hidden' | 'revealed' | 'unlocked'>;

export interface TextRun {
  text: string;
  /** Present for mask runs. */
  mask?: Mask;
}

/** Five progressive levels: 15%, 30%, 50%, 75%, 100% of eligible spans. */
export const PROGRESSIVE_LEVELS: readonly number[] = [0.15, 0.3, 0.5, 0.75, 1];
export const MAX_PROGRESSIVE_LEVEL = PROGRESSIVE_LEVELS.length - 1;

/** Small deterministic PRNG (mulberry32). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFor(text: string, lessonSeed: number): number {
  return (hashString(text) ^ Math.imul(lessonSeed >>> 0, 0x9e3779b1)) >>> 0;
}

/** Rounded-up counts per level, at least one per level when anything is eligible. */
export function progressiveLevelCounts(eligible: number): number[] {
  return PROGRESSIVE_LEVELS.map((p) => (eligible > 0 ? Math.max(1, Math.ceil(eligible * p)) : 0));
}

/**
 * Word-like token ranges for progressive masking. Punctuation, symbols and whitespace are never masked
 * by default, so punctuation stays as a contextual cue. Leading/trailing tokens can be locked by the teacher.
 */
export function tokenizeForMasking(text: string, lock: { leading?: boolean; trailing?: boolean } = {}): TextRange[] {
  const gs = graphemes(text);
  const tokens: TextRange[] = [];
  let startIdx = -1;
  let lastWordIdx = -1;
  const close = () => {
    if (startIdx >= 0 && lastWordIdx >= 0) tokens.push({ start: gs[startIdx].start, end: gs[lastWordIdx].end });
    startIdx = -1;
    lastWordIdx = -1;
  };
  for (let i = 0; i < gs.length; i++) {
    const g = gs[i];
    if (g.space) {
      close();
      continue;
    }
    const joins =
      g.word ||
      ((g.seg === "'" || g.seg === '’' || g.seg === '-' || g.seg === '_') &&
        startIdx >= 0 &&
        i + 1 < gs.length &&
        gs[i + 1].word);
    if (joins) {
      if (startIdx < 0) startIdx = i;
      if (g.word) lastWordIdx = i;
    } else {
      close();
    }
  }
  close();
  if (lock.leading && tokens.length > 1) tokens.shift();
  if (lock.trailing && tokens.length > 1) tokens.pop();
  return tokens;
}

export interface ProgressiveMaskSet {
  /** levels[k] holds the nested masks for 0-based level k. */
  levels: Mask[][];
  counts: number[];
  /** Number of eligible tokens in the text. */
  eligible: number;
}

/**
 * Seeded progressive masks. Higher levels are strict supersets of lower levels (nested, never re-randomised).
 * Mask ids are the token index, so they stay stable across seeds and levels.
 */
export function buildProgressiveMasks(
  text: string,
  seed: number,
  lock: { leading?: boolean; trailing?: boolean } = {},
): ProgressiveMaskSet {
  const tokens = tokenizeForMasking(text, lock);
  const order = tokens.map((_, i) => i);
  const rng = mulberry32(seed);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const all: Mask[] = order.map((tokenIndex) => ({
    id: `p${tokenIndex}`,
    start: tokens[tokenIndex].start,
    end: tokens[tokenIndex].end,
  }));
  const counts = progressiveLevelCounts(tokens.length);
  const levels = counts.map((count) => all.slice(0, count).sort((a, b) => a.start - b.start));
  return { levels, counts, eligible: tokens.length };
}

export interface TargetTerm {
  termId?: string;
  term: string;
}

export interface ClozeRules {
  /** Terms switched off for this lesson (default: all included targets masked). */
  byTermId?: Record<string, boolean>;
  /** Per-occurrence overrides keyed "<termId>:<occurrenceIndex>" = false to leave a blank visible. */
  occurrenceOverrides?: Record<string, boolean>;
}

/**
 * Vocabulary cloze masks: every occurrence of each included target term, non-target context stays visible.
 * Longer phrases win over shorter terms that overlap them.
 */
export function buildTermMasks(text: string, targets: TargetTerm[], rules: ClozeRules = {}): Mask[] {
  const prioritized = targets
    .map((t, order) => ({ ...t, order, len: graphemes(t.term).length }))
    .filter((t) => t.term.trim().length > 0)
    .sort((a, b) => b.len - a.len || a.order - b.order);
  const masks: Mask[] = [];
  const overlaps = (start: number, end: number) => masks.some((m) => start < m.end && end > m.start);
  const seen = new Set<string>();
  for (const t of prioritized) {
    if (t.termId && rules.byTermId && rules.byTermId[t.termId] === false) continue;
    const occurrences = findOccurrences(text, t.term);
    occurrences.forEach((range, index) => {
      const key = `${t.termId ?? 'term'}:${index}`;
      if (rules.occurrenceOverrides && rules.occurrenceOverrides[key] === false) return;
      const id = t.termId ? `t:${t.termId}:${index}` : `w:${t.order}:${index}`;
      if (seen.has(id) || overlaps(range.start, range.end)) return;
      seen.add(id);
      masks.push({ id, start: range.start, end: range.end, termId: t.termId, target: text.slice(range.start, range.end) });
    });
  }
  return masks.sort((a, b) => a.start - b.start);
}

export interface Chunk {
  /** Position of the chunk in the original sentence order. */
  index: number;
  start: number;
  end: number;
  text: string;
}

export interface ChunkedSentence {
  chunks: Chunk[];
  /** Shuffled chunk indices (never the original order when there is more than one chunk). */
  shuffled: number[];
}

/** Split a sentence into 1–`maxChunks` balanced chunks and return a seeded, non-identity shuffle. */
export function chunkSentence(text: string, seed: number, maxChunks = 4): ChunkedSentence {
  const tokens = tokenizeForMasking(text);
  const whole: Chunk[] = [{ index: 0, start: 0, end: text.length, text }];
  if (tokens.length < 2 || maxChunks < 2) return { chunks: whole, shuffled: [0] };
  const k = Math.min(maxChunks, tokens.length);
  const base = Math.floor(tokens.length / k);
  const rem = tokens.length % k;
  const chunks: Chunk[] = [];
  let cursor = 0;
  for (let c = 0; c < k; c++) {
    const size = base + (c < rem ? 1 : 0);
    const first = tokens[cursor];
    cursor += size;
    // Each chunk runs up to the next chunk's first token (or the end of the text), so trailing punctuation
    // stays with its chunk and joining the chunks reproduces the sentence exactly.
    const end = cursor < tokens.length ? tokens[cursor].start : text.length;
    const chunkText = text.slice(first.start, end).trimEnd();
    chunks.push({ index: c, start: first.start, end: first.start + chunkText.length, text: chunkText });
  }
  if (chunks.length <= 1) return { chunks: whole, shuffled: [0] };
  const shuffled = chunks.map((c) => c.index);
  const rng = mulberry32(seed);
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  if (shuffled.every((v, i) => v === i)) [shuffled[0], shuffled[1]] = [shuffled[1], shuffled[0]];
  return { chunks, shuffled };
}

/**
 * Guard used before rendering anything: keep only masks that are in bounds, ordered, on grapheme
 * boundaries, non-empty and non-overlapping.
 */
export function validateMasks(text: string, masks: Mask[]): Mask[] {
  const sorted = [...masks].sort((a, b) => a.start - b.start || a.end - b.end);
  const out: Mask[] = [];
  let lastEnd = 0;
  for (const m of sorted) {
    if (!Number.isInteger(m.start) || !Number.isInteger(m.end)) continue;
    if (m.start < lastEnd || m.end > text.length || m.end <= m.start) continue;
    if (!isGraphemeBoundary(text, m.start) || !isGraphemeBoundary(text, m.end)) continue;
    out.push(m);
    lastEnd = m.end;
  }
  return out;
}

/** Split immutable text into plain runs and mask runs. Original characters are never altered. */
export function renderRuns(text: string, masks: Mask[]): TextRun[] {
  const valid = validateMasks(text, masks);
  const runs: TextRun[] = [];
  let pos = 0;
  for (const mask of valid) {
    if (mask.start > pos) runs.push({ text: text.slice(pos, mask.start) });
    runs.push({ text: text.slice(mask.start, mask.end), mask });
    pos = mask.end;
  }
  if (pos < text.length) runs.push({ text: text.slice(pos) });
  return runs;
}

/** Mask ids currently not visible as answers: hidden masks only. Revealed and unlocked masks show their text. */
export function hiddenMaskIds(masks: Mask[], status: RevealStatus): string[] {
  return masks.filter((m) => (status[m.id] ?? 'hidden') === 'hidden').map((m) => m.id);
}

/** Extract the answer text for a mask from the original string. */
export function maskAnswer(text: string, mask: Mask): string {
  return text.slice(mask.start, mask.end);
}
