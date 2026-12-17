/**
 * Validation at every trust boundary (blueprint §05, §09, §10):
 *  - lesson JSON export/import (schemaVersion 1)
 *  - optional AI adapter responses (structured output only, never rendered unvalidated)
 *  - cards and spans before they are rendered
 */
import { locateTarget } from './cards';
import { findOccurrences, isGraphemeBoundary } from './segment';
import type { GeneratedSentence } from './generate';
import {
  ACTIVITY_MODES,
  DEFAULT_SETTINGS,
  LEARNER_LEVELS,
  SCHEMA_VERSION,
  SUBJECT_THEMES,
  TENSE_KEYS,
  type ActivityMode,
  type Card,
  type CardProvenance,
  type HintLanguage,
  type LearnerLevel,
  type Lesson,
  type LessonMode,
  type LessonSettings,
  type LessonStage,
  type PartOfSpeech,
  type Source,
  type SourceKind,
  type SourceLine,
  type SubjectTheme,
  type TargetSpan,
  type TenseKey,
  type Term,
} from './types';

export const MAX_EXPORT_BYTES = 3 * 1024 * 1024;
export const MAX_EXPORTED_TERMS = 500;
export const MAX_EXPORTED_CARDS = 800;

const PARTS_OF_SPEECH: PartOfSpeech[] = ['person', 'thing', 'animal', 'place', 'food', 'verb', 'adjective', 'abstract', 'event', 'phrase'];
const PROVENANCES: CardProvenance[] = ['original', 'template', 'ai', 'manual'];
const SOURCE_KINDS: SourceKind[] = ['paste', 'txt', 'csv', 'docx', 'pdf', 'image', 'sample', 'manual'];
const STAGES: LessonStage[] = ['review', 'generate', 'present'];
const HINT_LANGUAGES: HintLanguage[] = ['none', 'en', 'zh-Hans'];
const LOCALES = ['en-GB', 'zh-Hans'];

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** Strip control characters and cap length, for strings that came from untrusted sources. */
export function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').slice(0, maxLength);
}

/** Validate one card's target spans against its immutable text. Returns human-readable problems. */
export function validateCardSpans(card: Card): string[] {
  const problems: string[] = [];
  if (!isStr(card.text) || card.text.length === 0) problems.push('empty-text');
  let lastEnd = 0;
  for (const span of [...card.targetSpans].sort((a, b) => a.start - b.start)) {
    if (!isInt(span.start) || !isInt(span.end)) {
      problems.push('span-not-integer');
      continue;
    }
    if (span.start < lastEnd || span.end > card.text.length || span.end <= span.start) {
      problems.push('span-out-of-bounds-or-overlap');
      continue;
    }
    if (!isGraphemeBoundary(card.text, span.start) || !isGraphemeBoundary(card.text, span.end)) {
      problems.push('span-misaligned');
      continue;
    }
    if (card.text.slice(span.start, span.end) !== span.surface) problems.push('span-surface-mismatch');
    lastEnd = span.end;
  }
  return problems;
}

export function validateSettings(raw: unknown): LessonSettings {
  const out: LessonSettings = { ...DEFAULT_SETTINGS };
  if (!isObj(raw)) return out;
  if (LEARNER_LEVELS.includes(raw.level as LearnerLevel)) out.level = raw.level as LearnerLevel;
  if (isInt(raw.sentenceCount)) out.sentenceCount = Math.max(1, Math.min(30, raw.sentenceCount));
  if (TENSE_KEYS.includes(raw.tense as TenseKey)) out.tense = raw.tense as TenseKey;
  if (SUBJECT_THEMES.includes(raw.subject as SubjectTheme)) out.subject = raw.subject as SubjectTheme;
  if (HINT_LANGUAGES.includes(raw.hintLanguage as HintLanguage)) out.hintLanguage = raw.hintLanguage as HintLanguage;
  if (raw.spelling === 'en-GB' || raw.spelling === 'en-US') out.spelling = raw.spelling;
  if (raw.generator === 'local' || raw.generator === 'ai') out.generator = raw.generator;
  return out;
}

function parseTerm(raw: unknown): Term | null {
  if (!isObj(raw)) return null;
  const id = cleanText(raw.id, 80);
  const display = cleanText(raw.display, 200).trim();
  if (!id || !display) return null;
  const term: Term = {
    id,
    lemma: cleanText(raw.lemma, 200).trim().toLowerCase() || display.toLowerCase(),
    display,
    language: cleanText(raw.language, 40) || 'en',
    included: raw.included !== false,
  };
  if (isStr(raw.meaning) && raw.meaning.trim()) term.meaning = cleanText(raw.meaning, 500).trim();
  if (PARTS_OF_SPEECH.includes(raw.partOfSpeech as PartOfSpeech)) term.partOfSpeech = raw.partOfSpeech as PartOfSpeech;
  if (typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)) term.confidence = Math.max(0, Math.min(100, raw.confidence));
  if (isStr(raw.note) && raw.note.trim()) term.note = cleanText(raw.note, 500).trim();
  if (isObj(raw.sourceRef) && isStr(raw.sourceRef.sourceId)) {
    term.sourceRef = {
      sourceId: cleanText(raw.sourceRef.sourceId, 80),
      filename: isStr(raw.sourceRef.filename) ? cleanText(raw.sourceRef.filename, 260) : undefined,
      page: isInt(raw.sourceRef.page) ? raw.sourceRef.page : undefined,
      row: isInt(raw.sourceRef.row) ? raw.sourceRef.row : undefined,
    };
  }
  return term;
}

function parseCard(raw: unknown): Card | null {
  if (!isObj(raw)) return null;
  const id = cleanText(raw.id, 80);
  const text = cleanText(raw.text, 2000);
  if (!id || !text.trim()) return null;
  const spans: TargetSpan[] = [];
  if (Array.isArray(raw.targetSpans)) {
    if (raw.targetSpans.length > 40) return null;
    for (const s of raw.targetSpans) {
      if (!isObj(s)) return null;
      // A span that does not fit the text makes the whole card invalid: never silently drop data.
      if (!isInt(s.start) || !isInt(s.end) || s.start < 0 || s.end > text.length || s.end <= s.start) return null;
      spans.push({
        id: cleanText(s.id, 80) || `span_${spans.length}`,
        start: s.start,
        end: s.end,
        surface: isStr(s.surface) ? s.surface : text.slice(s.start, s.end),
        termId: isStr(s.termId) ? cleanText(s.termId, 80) : undefined,
        hint: isStr(s.hint) ? cleanText(s.hint, 300) : undefined,
        translation: isStr(s.translation) ? cleanText(s.translation, 300) : undefined,
      });
    }
  }
  const card: Card = {
    id,
    text,
    targetSpans: spans,
    termId: isStr(raw.termId) ? cleanText(raw.termId, 80) : spans[0]?.termId,
    hint: isStr(raw.hint) ? cleanText(raw.hint, 300) : undefined,
    translation: isStr(raw.translation) ? cleanText(raw.translation, 300) : undefined,
    provenance: PROVENANCES.includes(raw.provenance as CardProvenance) ? (raw.provenance as CardProvenance) : 'manual',
    approved: raw.approved === true,
  };
  if (raw.edited === true) card.edited = true;
  if (raw.needsReview === true) card.needsReview = true;
  return card;
}

function parseSource(raw: unknown): Source | null {
  if (!isObj(raw)) return null;
  const id = cleanText(raw.id, 80);
  if (!id) return null;
  const warnings = Array.isArray(raw.warnings) ? raw.warnings.slice(0, 20).map((w) => cleanText(w, 300)).filter(Boolean) : [];
  return {
    id,
    kind: SOURCE_KINDS.includes(raw.kind as SourceKind) ? (raw.kind as SourceKind) : 'manual',
    filename: isStr(raw.filename) ? cleanText(raw.filename, 260) : undefined,
    page: isInt(raw.page) ? raw.page : undefined,
    extractedText: isStr(raw.extractedText) ? cleanText(raw.extractedText, 100_000) : undefined,
    warnings,
  };
}

function parseSourceLine(raw: unknown): SourceLine | null {
  if (!isObj(raw)) return null;
  const sourceId = cleanText(raw.sourceId, 80);
  const text = cleanText(raw.text, 2000).trim();
  if (!sourceId || !text) return null;
  const line: SourceLine = { sourceId, text };
  if (isStr(raw.filename)) line.filename = cleanText(raw.filename, 260);
  if (isInt(raw.page)) line.page = raw.page;
  if (isInt(raw.row)) line.row = raw.row;
  if (typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)) line.confidence = Math.max(0, Math.min(100, raw.confidence));
  return line;
}

/**
 * Validate an imported lesson JSON document. Rejects unsupported schema versions and malformed data with
 * guidance instead of partially guessing. Returns a sanitised Lesson on success.
 */
export function validateLessonExport(raw: unknown, now: Date = new Date()): { ok: true; lesson: Lesson } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!isObj(raw)) return { ok: false, errors: ['not-an-object'] };
  if (raw.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, errors: [`unsupported-schema-version:${String(raw.schemaVersion).slice(0, 20)}`] };
  }
  const id = cleanText(raw.id, 80);
  if (!id) errors.push('missing-id');
  const title = cleanText(raw.title, 200).trim() || 'Untitled lesson';
  const mode: LessonMode = raw.mode === 'passage' ? 'passage' : 'vocabulary';
  const stage: LessonStage = STAGES.includes(raw.stage as LessonStage) ? (raw.stage as LessonStage) : 'review';

  if (!Array.isArray(raw.terms)) errors.push('terms-not-array');
  if (raw.cards !== undefined && !Array.isArray(raw.cards)) errors.push('cards-not-array');

  const terms: Term[] = [];
  const termIds = new Set<string>();
  if (Array.isArray(raw.terms)) {
    if (raw.terms.length > MAX_EXPORTED_TERMS) errors.push('too-many-terms');
    for (const [i, item] of raw.terms.slice(0, MAX_EXPORTED_TERMS).entries()) {
      const term = parseTerm(item);
      if (!term) {
        errors.push(`invalid-term:${i}`);
        continue;
      }
      if (termIds.has(term.id)) {
        errors.push(`duplicate-term-id:${term.id}`);
        continue;
      }
      termIds.add(term.id);
      terms.push(term);
    }
  }

  const cards: Card[] = [];
  const cardIds = new Set<string>();
  if (Array.isArray(raw.cards)) {
    if (raw.cards.length > MAX_EXPORTED_CARDS) errors.push('too-many-cards');
    for (const [i, item] of raw.cards.slice(0, MAX_EXPORTED_CARDS).entries()) {
      const card = parseCard(item);
      if (!card) {
        errors.push(`invalid-card:${i}`);
        continue;
      }
      if (cardIds.has(card.id)) {
        errors.push(`duplicate-card-id:${card.id}`);
        continue;
      }
      const problems = validateCardSpans(card);
      if (problems.length > 0) {
        errors.push(`invalid-card-spans:${i}:${problems[0]}`);
        continue;
      }
      cardIds.add(card.id);
      cards.push(card);
    }
  }

  const sources = Array.isArray(raw.sources) ? raw.sources.slice(0, 200).map(parseSource).filter((s): s is Source => s !== null) : [];
  const sourceLines = Array.isArray(raw.sourceLines) ? raw.sourceLines.slice(0, 5000).map(parseSourceLine).filter((l): l is SourceLine => l !== null) : [];

  if (errors.length > 0) return { ok: false, errors: errors.slice(0, 20) };

  const createdAt = isStr(raw.createdAt) && !Number.isNaN(Date.parse(raw.createdAt)) ? raw.createdAt : now.toISOString();
  const updatedAt = isStr(raw.updatedAt) && !Number.isNaN(Date.parse(raw.updatedAt)) ? raw.updatedAt : createdAt;
  const contentLanguage = cleanText(raw.contentLanguage, 40).trim() || (mode === 'vocabulary' ? 'en' : 'en');

  const lesson: Lesson = {
    schemaVersion: SCHEMA_VERSION,
    id,
    title,
    locale: LOCALES.includes(cleanText(raw.locale, 10)) ? cleanText(raw.locale, 10) : 'en-GB',
    contentLanguage,
    mode,
    stage,
    createdAt,
    updatedAt,
    sourceIds: Array.isArray(raw.sourceIds) ? raw.sourceIds.filter(isStr).slice(0, 200).map((s) => cleanText(s, 80)) : [],
    sources,
    sourceLines,
    terms,
    cards,
    settings: validateSettings(raw.settings),
  };
  if (raw.isSample === true) lesson.isSample = true;
  return { ok: true, lesson };
}

/** Parse and validate an exported Redact lesson JSON string (bounded in size before parsing). */
export function parseLessonExport(json: string): { ok: true; lesson: Lesson } | { ok: false; errors: string[] } {
  if (typeof json !== 'string') return { ok: false, errors: ['not-text'] };
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > MAX_EXPORT_BYTES) return { ok: false, errors: ['file-too-large'] };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ['invalid-json'] };
  }
  return validateLessonExport(raw);
}

export function validateSessionMode(value: unknown): ActivityMode | null {
  return ACTIVITY_MODES.includes(value as ActivityMode) ? (value as ActivityMode) : null;
}

// ── AI adapter response validation ─────────────────────────────────────────────────────────────────────────

export interface AiTermInput {
  id: string;
  display: string;
  meaning?: string;
}

export interface AiParseOptions {
  maxCards: number;
  allowTranslation: boolean;
}

export type AiParseResult =
  | { ok: true; sentences: GeneratedSentence[]; rejected: number }
  | { ok: false; errors: string[] };

/**
 * Validate the optional AI adapter's structured output. Only allowlisted fields are read; sentences must
 * be short, single-paragraph, and must actually contain the target term (or the teacher's phrase).
 * Invalid items are rejected and counted; if nothing valid remains the whole response is rejected.
 */
export function validateAiCards(raw: unknown, inputs: AiTermInput[], opts: AiParseOptions): AiParseResult {
  const errors: string[] = [];
  if (!isObj(raw) || !Array.isArray(raw.cards)) return { ok: false, errors: ['missing-cards-array'] };
  const byKey = new Map<string, AiTermInput>();
  for (const input of inputs) byKey.set(input.display.trim().toLowerCase(), input);

  const sentences: GeneratedSentence[] = [];
  const used = new Set<string>();
  let rejected = 0;

  for (const item of raw.cards.slice(0, opts.maxCards * 2 + 4)) {
    if (!isObj(item)) {
      rejected++;
      continue;
    }
    const termKey = cleanText(item.term, 120).trim().toLowerCase();
    const input = byKey.get(termKey);
    if (!input || used.has(input.id)) {
      rejected++;
      continue;
    }
    const sentence = cleanText(item.sentence, 400).replace(/\s+/g, ' ').trim();
    if (sentence.length < 4 || sentence.length > 300 || !/[.!?]$/.test(sentence) || /[{}<>]/.test(sentence)) {
      rejected++;
      continue;
    }
    if (sentences.some((s) => s.sentence.toLowerCase() === sentence.toLowerCase())) {
      rejected++;
      continue;
    }
    // The target span must exist in the sentence: prefer the model's `target`, then the term itself.
    const targetCandidate = cleanText(item.target, 80).trim();
    const found =
      locateTarget(sentence, [targetCandidate || input.display, input.display]) ??
      (() => {
        const occ = findOccurrences(sentence, targetCandidate || input.display, { wholeWord: false });
        return occ.length > 0 ? { ...occ[0], surface: sentence.slice(occ[0].start, occ[0].end) } : null;
      })();
    if (!found) {
      rejected++;
      continue;
    }
    const hint = cleanText(item.hint, 160).replace(/\s+/g, ' ').trim();
    const translation = cleanText(item.translation, 80).replace(/\s+/g, ' ').trim();
    const sentenceOut: GeneratedSentence = {
      termId: input.id,
      sentence,
      surface: found.surface,
      targetStart: found.start,
      targetEnd: found.end,
      hint: hint || input.meaning || undefined,
      translation: opts.allowTranslation && translation ? translation : undefined,
    };
    sentences.push(sentenceOut);
    used.add(input.id);
    if (sentences.length >= opts.maxCards) break;
  }

  if (sentences.length === 0) {
    errors.push(rejected > 0 ? 'no-valid-cards' : 'empty-response');
    return { ok: false, errors };
  }
  return { ok: true, sentences, rejected };
}
