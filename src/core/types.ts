/**
 * Canonical Redact entities (blueprint §09). Everything persisted or exported uses these shapes.
 * Schema version 1. The original text is always kept verbatim; masks are derived, never destructive.
 */

export type UiLocale = 'en-GB' | 'zh-Hans';
export type LessonMode = 'vocabulary' | 'passage';
export type CardProvenance = 'original' | 'template' | 'ai' | 'manual';
export type PartOfSpeech =
  | 'person'
  | 'thing'
  | 'animal'
  | 'place'
  | 'food'
  | 'verb'
  | 'adjective'
  | 'abstract'
  | 'event'
  | 'phrase';

export type SourceKind = 'paste' | 'txt' | 'csv' | 'docx' | 'pdf' | 'image' | 'sample' | 'manual';

export interface SourceRef {
  sourceId: string;
  filename?: string;
  page?: number;
  row?: number;
}

export interface Term {
  id: string;
  /** Normalised lookup key (lower-cased, NFC). */
  lemma: string;
  /** Original spelling shown to the teacher and used as the default target. */
  display: string;
  meaning?: string;
  /** Language code of `display`, e.g. "en", "zh-Hans". */
  language: string;
  partOfSpeech?: PartOfSpeech;
  sourceRef?: SourceRef;
  /** OCR confidence 0–100 when the term came from a scan. */
  confidence?: number;
  /** Included terms are used for generation and cloze targets. */
  included: boolean;
  /** Free-form teacher note (for example "tagged as person noun"). */
  note?: string;
}

export interface Source {
  id: string;
  kind: SourceKind;
  filename?: string;
  page?: number;
  extractedText?: string;
  warnings: string[];
}

/** One extracted line with provenance. Used to build the bank and to keep source references. */
export interface SourceLine {
  sourceId: string;
  filename?: string;
  page?: number;
  row?: number;
  text: string;
  /** OCR confidence 0–100 when available. */
  confidence?: number;
  /** True when this line is part of a passage supplied by the teacher (or detected as running text). */
  forcePassage?: boolean;
}

export interface TargetSpan {
  id: string;
  /** UTF-16 offsets into Card.text, aligned to grapheme boundaries. */
  start: number;
  end: number;
  /** The exact surface text found at [start, end). */
  surface: string;
  termId?: string;
  hint?: string;
  translation?: string;
}

export interface Card {
  id: string;
  text: string;
  targetSpans: TargetSpan[];
  /** Primary term (the target phrase). */
  termId?: string;
  hint?: string;
  translation?: string;
  provenance: CardProvenance;
  approved: boolean;
  edited?: boolean;
  /** True when the sentence relies on a teacher tag rather than a known lexicon entry ("Check phrasing"). */
  needsReview?: boolean;
}

export type LearnerLevel = 'pre-A1' | 'A1' | 'A2' | 'B1' | 'B2' | 'C1';
export const LEARNER_LEVELS: LearnerLevel[] = ['pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1'];

export type TenseKey =
  | 'present-simple'
  | 'present-continuous'
  | 'past-simple'
  | 'past-continuous'
  | 'future'
  | 'present-perfect'
  | 'mixed';
export const TENSE_KEYS: TenseKey[] = [
  'present-simple',
  'present-continuous',
  'past-simple',
  'past-continuous',
  'future',
  'present-perfect',
  'mixed',
];

export type SubjectTheme = 'any' | 'school' | 'home' | 'community' | 'nature' | 'science' | 'travel' | 'health' | 'sports';
export const SUBJECT_THEMES: SubjectTheme[] = [
  'any',
  'school',
  'home',
  'community',
  'nature',
  'science',
  'travel',
  'health',
  'sports',
];

export type HintLanguage = 'none' | 'en' | 'zh-Hans';
export type Spelling = 'en-GB' | 'en-US';

export interface LessonSettings {
  level: LearnerLevel;
  sentenceCount: number;
  tense: TenseKey;
  subject: SubjectTheme;
  hintLanguage: HintLanguage;
  spelling: Spelling;
  generator: 'local' | 'ai';
}

export const DEFAULT_SETTINGS: LessonSettings = {
  level: 'A1',
  sentenceCount: 8,
  tense: 'mixed',
  subject: 'any',
  hintLanguage: 'none',
  spelling: 'en-GB',
  generator: 'local',
};

export type LessonStage = 'review' | 'generate' | 'present';

export interface Lesson {
  schemaVersion: 1;
  id: string;
  title: string;
  /** Interface locale the lesson was created with (does not change content). */
  locale: string;
  /** Content language code: "en", "zh-Hans", "manual:…". */
  contentLanguage: string;
  mode: LessonMode;
  stage: LessonStage;
  createdAt: string;
  updatedAt: string;
  sourceIds: string[];
  sources: Source[];
  sourceLines: SourceLine[];
  terms: Term[];
  cards: Card[];
  settings: LessonSettings;
  isSample?: boolean;
}

export type ActivityMode = 'passage' | 'vocab-cloze' | 'progressive' | 'reconstruction';
export const ACTIVITY_MODES: ActivityMode[] = ['passage', 'vocab-cloze', 'progressive', 'reconstruction'];

export interface Session {
  schemaVersion: 1;
  lessonId: string;
  /** Index of the card being presented. */
  cardIndex: number;
  mode: ActivityMode;
  /** 0-based progressive level actually shown; -1 means "everything visible" (passage / cloze start). */
  level: number;
  seed: number;
  /** Mask ids the teacher has revealed, keyed by card id. */
  revealedIdsByCard: Record<string, string[]>;
  /** Passage (mark text) mode only: word ids the teacher clicked to redact, keyed by card id. */
  redactedIdsByCard?: Record<string, string[]>;
  timerEnabled: boolean;
  timerSeconds: number;
  startedAt?: string;
  updatedAt: string;
}

export const SCHEMA_VERSION = 1 as const;

/** Progress report shared by the import pipeline and the UI. */
export interface ImportProgress {
  stage: 'reading' | 'extracting' | 'ocr' | 'done';
  file?: string;
  fileIndex: number;
  fileCount: number;
  /** 0–1 within the current stage/file. */
  fraction: number;
  detail?: string;
}
