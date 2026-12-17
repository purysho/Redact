/**
 * Grapheme-safe text utilities. Offsets are UTF-16 indices into the original string, always aligned to
 * grapheme cluster boundaries and never overlapping.
 */

export interface Grapheme {
  seg: string;
  start: number;
  end: number;
  /** Case-folded per grapheme so comparison never changes string length. */
  lower: string;
  space: boolean;
  word: boolean;
}

export interface TextRange {
  start: number;
  end: number;
}

const WORD_RE = /[\p{L}\p{N}\p{M}]/u;
const SPACE_RE = /^\s+$/u;
const CJK_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

let segmenter: Intl.Segmenter | null | undefined;

function getSegmenter(): Intl.Segmenter | null {
  if (segmenter !== undefined) return segmenter;
  try {
    segmenter = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
  } catch {
    segmenter = null;
  }
  return segmenter;
}

export function graphemes(text: string): Grapheme[] {
  const out: Grapheme[] = [];
  const seg = getSegmenter();
  if (seg) {
    for (const part of seg.segment(text)) {
      out.push(makeGrapheme(part.segment, part.index));
    }
  } else {
    let index = 0;
    for (const ch of Array.from(text)) {
      out.push(makeGrapheme(ch, index));
      index += ch.length;
    }
  }
  return out;
}

function makeGrapheme(segment: string, start: number): Grapheme {
  return {
    seg: segment,
    start,
    end: start + segment.length,
    lower: segment.toLocaleLowerCase(),
    space: SPACE_RE.test(segment),
    word: WORD_RE.test(segment),
  };
}

export function isWordGrapheme(seg: string): boolean {
  return WORD_RE.test(seg);
}

export function containsCjk(text: string): boolean {
  return CJK_RE.test(text);
}

/** True when `index` falls on a grapheme-cluster boundary of `text`. */
export function isGraphemeBoundary(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return true;
  if (typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    for (const part of graphemes(text)) {
      if (part.start === index) return true;
      if (part.start > index) return false;
    }
    return false;
  }
  // Fallback approximation: not inside a surrogate pair or before a combining mark.
  const code = text.charCodeAt(index);
  if (code >= 0xdc00 && code <= 0xdfff) return false;
  const next = text.codePointAt(index);
  if (next !== undefined) {
    const ch = String.fromCodePoint(next);
    if (/\p{M}/u.test(ch)) return false;
  }
  return true;
}

/** Snap [start, end] outward to grapheme boundaries. */
export function snapRange(text: string, start: number, end: number): TextRange {
  const gs = graphemes(text);
  let s = Math.max(0, Math.min(text.length, start));
  let e = Math.max(0, Math.min(text.length, end));
  for (const g of gs) {
    if (s > g.start && s < g.end) s = g.start;
    if (e > g.start && e < g.end) e = g.end;
  }
  if (e < s) e = s;
  return { start: s, end: e };
}

export interface OccurrenceOptions {
  /** Default true for spaced scripts; CJK terms never require word boundaries. */
  wholeWord?: boolean;
}

/**
 * Find every non-overlapping occurrence of `term` in `text`.
 * Case-insensitive, tolerates any whitespace between words of a multiword term,
 * handles Unicode, multiword phrases and CJK (where spaces are not word boundaries).
 */
export function findOccurrences(text: string, term: string, options: OccurrenceOptions = {}): TextRange[] {
  const needleRaw = term.normalize('NFC').trim();
  if (!needleRaw || !text) return [];
  const gs = graphemes(text);
  if (gs.length === 0) return [];

  const tokens = needleRaw.split(/\s+/u).filter(Boolean);
  const needles = tokens.map((tok) => graphemes(tok).map((g) => g.lower));
  if (needles.length === 0 || needles.some((n) => n.length === 0)) return [];

  const cjk = containsCjk(needleRaw);
  const wholeWord = options.wholeWord ?? !cjk;
  const firstIsWord = WORD_RE.test(needles[0][0]);
  const lastNeedle = needles[needles.length - 1];
  const lastIsWord = WORD_RE.test(lastNeedle[lastNeedle.length - 1]);

  const ranges: TextRange[] = [];
  let i = 0;
  while (i < gs.length) {
    if (gs[i].space) {
      i++;
      continue;
    }
    let cursor = i;
    let ok = true;
    for (let t = 0; t < needles.length && ok; t++) {
      if (t > 0) {
        let ws = 0;
        while (cursor < gs.length && gs[cursor].space) {
          cursor++;
          ws++;
        }
        if (ws === 0) {
          ok = false;
          break;
        }
      }
      const needle = needles[t];
      for (let k = 0; k < needle.length; k++, cursor++) {
        if (cursor >= gs.length || gs[cursor].lower !== needle[k]) {
          ok = false;
          break;
        }
      }
    }
    if (!ok) {
      i++;
      continue;
    }
    if (wholeWord) {
      const before = i > 0 ? gs[i - 1] : null;
      const after = cursor < gs.length ? gs[cursor] : null;
      if (firstIsWord && before && before.word && !before.space) {
        i += 1;
        continue;
      }
      if (lastIsWord && after && after.word) {
        i++;
        continue;
      }
    }
    ranges.push({ start: gs[i].start, end: gs[cursor - 1].end });
    i = cursor;
  }
  return ranges;
}

/** Split text into whitespace-separated word tokens (grapheme-safe). */
export function wordTokens(text: string): TextRange[] {
  const gs = graphemes(text);
  const tokens: TextRange[] = [];
  let startIdx = -1;
  for (let i = 0; i < gs.length; i++) {
    if (gs[i].space) {
      if (startIdx >= 0) {
        tokens.push({ start: gs[startIdx].start, end: gs[i - 1].end });
        startIdx = -1;
      }
    } else if (startIdx < 0) {
      startIdx = i;
    }
  }
  if (startIdx >= 0) tokens.push({ start: gs[startIdx].start, end: gs[gs.length - 1].end });
  return tokens;
}
