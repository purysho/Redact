/**
 * Lesson operations: creation, bank → terms, passage cards, generated sentences → cards, and merging new
 * import results into an existing lesson. All functions are pure and return new objects.
 */
import type { BankLine } from './bankTypes';
import { makeCard } from './cards';
import type { GeneratedSentence } from './generate';
import { newId } from './ids';
import { buildTermMasks, tokenizeForMasking } from './mask';
import { buildBank, normaliseKey, stripListMarker, suggestLanguage, type BankCandidate } from './normalise';
import { findOccurrences } from './segment';
import {
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type Card,
  type CardProvenance,
  type Lesson,
  type LessonMode,
  type LessonSettings,
  type Source,
  type SourceLine,
  type Term,
  type UiLocale,
} from './types';

export const MAX_SOURCE_TEXT = 20_000;

export function nowIso(): string {
  return new Date().toISOString();
}

export function emptyLesson(opts: { mode: LessonMode; locale: UiLocale; title?: string; isSample?: boolean }): Lesson {
  const now = nowIso();
  const lesson: Lesson = {
    schemaVersion: SCHEMA_VERSION,
    id: newId('lesson'),
    title: opts.title ?? '',
    locale: opts.locale,
    contentLanguage: 'en',
    mode: opts.mode,
    stage: 'review',
    createdAt: now,
    updatedAt: now,
    sourceIds: [],
    sources: [],
    sourceLines: [],
    terms: [],
    cards: [],
    settings: { ...DEFAULT_SETTINGS },
  };
  if (opts.isSample) lesson.isSample = true;
  return lesson;
}

export interface AddLinesResult {
  lesson: Lesson;
  addedTerms: number;
  updatedTerms: number;
  duplicates: number;
  capped: number;
  suggestions: number;
}

/** Turn one candidate pair into a Term. */
export function termFromCandidate(candidate: BankCandidate, index: number): Term {
  const line = candidate.line;
  const meaning = candidate.meaning?.trim() || undefined;
  // A meaning written in another script (e.g. Chinese for an English headword) is the hint language.
  const termLanguage = suggestLanguage(candidate.display);
  const meaningLanguage = meaning ? suggestLanguage(meaning) : termLanguage;
  const confidence = line.confidence;
  const term: Term = {
    id: newId('term'),
    lemma: normaliseKey(candidate.display),
    display: candidate.display,
    language: meaningLanguage !== termLanguage && meaningLanguage !== 'und' ? meaningLanguage : termLanguage,
    included: true,
  };
  if (meaning) term.meaning = meaning;
  if (confidence !== undefined) term.confidence = Math.round(confidence);
  term.sourceRef = { sourceId: line.sourceId, filename: line.filename, page: line.page, row: line.row };
  void index;
  return term;
}

/**
 * Add extracted lines (and their source) to a lesson, building vocabulary candidates and passage cards.
 * Deduplicates case-insensitively against existing terms; keeps multiword terms intact.
 */
export function addLinesToLesson(lesson: Lesson, source: Source, lines: BankLine[]): AddLinesResult {
  const sourceLines: SourceLine[] = lines.map((l) => ({
    sourceId: l.sourceId,
    filename: l.filename,
    page: l.page,
    row: l.row,
    text: l.text,
    confidence: l.confidence,
    forcePassage: l.forcePassage,
  }));
  const bank = buildBank(lines);
  const existing = new Map(lesson.terms.map((t) => [t.lemma, t] as const));
  const terms = lesson.terms.map((t) => ({ ...t }));
  let addedTerms = 0;
  let updatedTerms = 0;
  let duplicates = 0;
  let capped = 0;
  let suggestions = 0;

  const room = Math.max(0, 200 - terms.length);
  for (const c of bank.candidates) {
    const key = normaliseKey(c.display);
    const found = existing.get(key) ?? terms.find((t) => t.lemma === key);
    if (found) {
      duplicates++;
      if (!found.meaning && c.meaning) {
        found.meaning = c.meaning;
        updatedTerms++;
      }
      if (found.confidence === undefined && c.line.confidence !== undefined) found.confidence = Math.round(c.line.confidence);
      continue;
    }
    if (addedTerms >= room) {
      capped++;
      continue;
    }
    const term = termFromCandidate(c, addedTerms);
    const lowConfidence = term.confidence !== undefined && term.confidence < 75;
    const cjkMeaning = term.language !== 'en' && term.language !== 'und' && term.language !== 'zh-Hans';
    if (lowConfidence || cjkMeaning) suggestions++;
    terms.push(term);
    existing.set(key, term);
    addedTerms++;
  }

  const sources = [...lesson.sources.filter((s) => s.id !== source.id), sanitiseSource(source)];
  const sourceIds = Array.from(new Set([...lesson.sourceIds, source.id]));
  const mergedLines = [...lesson.sourceLines, ...sourceLines].slice(-5000);

  // Passage cards: original wording, one card per line/sentence, masked at the terms it contains.
  let cards = lesson.cards;
  const passageCandidates = bank.passageLines;
  if (lesson.mode === 'passage' && passageCandidates.length > 0) {
    const newCards = cardsFromPassage(passageCandidates, terms);
    const existingTexts = new Set(cards.map((c) => c.text));
    const fresh = newCards.filter((c) => !existingTexts.has(c.text));
    cards = [...cards, ...fresh].slice(0, 400);
  }

  return {
    lesson: {
      ...lesson,
      sources,
      sourceIds,
      sourceLines: mergedLines,
      terms,
      cards,
      contentLanguage: detectContentLanguage(terms, lesson.contentLanguage),
      stage: lesson.stage === 'review' ? 'review' : lesson.stage,
      updatedAt: nowIso(),
    },
    addedTerms,
    updatedTerms,
    duplicates,
    capped,
    suggestions,
  };
}

export function sanitiseSource(source: Source): Source {
  const out: Source = { id: source.id, kind: source.kind, warnings: source.warnings.slice(0, 20) };
  if (source.filename) out.filename = source.filename;
  if (source.page !== undefined) out.page = source.page;
  if (source.extractedText !== undefined) out.extractedText = source.extractedText.slice(0, MAX_SOURCE_TEXT);
  return out;
}

/** Content language is a teacher setting; this only suggests a default from the data. */
export function detectContentLanguage(terms: Term[], fallback: string): string {
  let en = 0;
  let zh = 0;
  for (const t of terms) {
    if (/^en/.test(t.language)) en++;
    else if (/^zh/.test(t.language)) zh++;
  }
  if (en === 0 && zh > 0) return 'zh-Hans';
  return fallback;
}

/** Vocabulary cards: one generated sentence per term, with a validated target span. */
export function cardsFromGenerated(sentences: GeneratedSentence[], terms: Term[], provenance: CardProvenance): Card[] {
  const cards: Card[] = [];
  sentences.forEach((s, index) => {
    const term = terms.find((t) => t.id === s.termId);
    const text = s.sentence.trim();
    if (findOccurrences(text, s.surface).length === 0) return;
    const card = makeCard(
      text,
      [{ start: s.targetStart, end: s.targetEnd, termId: s.termId, hint: s.hint, translation: s.translation }],
      {
        termId: s.termId,
        hint: s.hint ?? term?.meaning,
        translation: s.translation,
        provenance,
        needsReview: s.needsReview,
      },
    );
    // Preserve the engine's order for numbering and step-through; ids stay unique.
    void index;
    cards.push(card);
  });
  return cards;
}

/**
 * Passage cards keep the teacher's original wording. Masks target the lesson's vocabulary terms where
 * they appear; key punctuation and the first/last words of each sentence stay visible.
 */
export function cardsFromPassage(lines: BankLine[], terms: Term[], provenance: CardProvenance = 'original'): Card[] {
  const included = terms.filter((t) => t.included && t.display.trim().length >= 2);
  const targets = included.map((t) => ({ termId: t.id, term: t.display }));
  const cards: Card[] = [];
  for (const line of lines) {
    const text = line.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    // A line that is still just a list item (e.g. a short vocab line in passage mode) gets its list marker removed.
    const cleaned = stripListMarker(text) || text;
    const masks = buildTermMasks(cleaned, targets).filter((m) => {
      const tokens = tokenizeForMasking(cleaned);
      if (tokens.length === 0) return false;
      // Never mask the entire sentence; keep at least one visible token.
      return tokens.some((tk) => tk.end <= m.start || tk.start >= m.end);
    });
    const spans = masks.slice(0, 30).map((m) => {
      const term = terms.find((t) => t.id === m.termId);
      return { start: m.start, end: m.end, termId: m.termId, hint: term?.meaning, translation: term?.meaning };
    });
    const card = makeCard(cleaned, spans, { provenance, hint: undefined, translation: undefined });
    cards.push(card);
  }
  return cards;
}

/** Rebuild passage cards from scratch with the current terms (wording is preserved; spans refresh). */
export function rebuildPassageCards(lesson: Lesson): Lesson {
  if (lesson.mode !== 'passage') return lesson;
  const passageLines: BankLine[] = [];
  const seen = new Set<string>();
  for (const line of lesson.sourceLines) {
    if (!line.forcePassage) continue;
    if (seen.has(line.text)) continue;
    seen.add(line.text);
    passageLines.push({ sourceId: line.sourceId, text: line.text, page: line.page, row: line.row, filename: line.filename });
  }
  if (passageLines.length === 0) return lesson;
  const cards = cardsFromPassage(passageLines, lesson.terms);
  return { ...lesson, cards, updatedAt: nowIso() };
}

export function updateSettings(lesson: Lesson, patch: Partial<LessonSettings>): Lesson {
  return { ...lesson, settings: { ...lesson.settings, ...patch }, updatedAt: nowIso() };
}

export interface LessonSummary {
  id: string;
  title: string;
  mode: LessonMode;
  terms: number;
  cards: number;
  updatedAt: string;
  isSample?: boolean;
}

export function summariseLesson(lesson: Lesson): LessonSummary {
  const summary: LessonSummary = {
    id: lesson.id,
    title: lesson.title || 'Untitled lesson',
    mode: lesson.mode,
    terms: lesson.terms.length,
    cards: lesson.cards.length,
    updatedAt: lesson.updatedAt,
  };
  if (lesson.isSample) summary.isSample = true;
  return summary;
}

/** Title suggestion from the first source filename or a default. */
export function suggestTitle(filename?: string): string {
  if (!filename) return '';
  const base = filename.replace(/\.[a-z0-9]{1,6}$/i, '').replace(/[_-]+/g, ' ').trim();
  return base.slice(0, 80);
}
