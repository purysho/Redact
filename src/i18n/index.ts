/**
 * Interface dictionaries (blueprint: "all labels, errors, keyboard help and import feedback externalised").
 * Default locale is British English; Simplified Chinese is a full translation. Content language is
 * independent of the interface locale.
 */
import enGB from './en-GB.json';
import zhHans from './zh-Hans.json';
import type { ActivityMode, CardProvenance, HintLanguage, LearnerLevel, PartOfSpeech, SubjectTheme, TenseKey, UiLocale } from '../core/types';

export type Dict = Record<string, string>;
export const DICTIONARIES: Record<UiLocale, Dict> = { 'en-GB': enGB as Dict, 'zh-Hans': zhHans as Dict };
export const LOCALES: UiLocale[] = ['en-GB', 'zh-Hans'];
export const LOCALE_NAMES: Record<UiLocale, string> = { 'en-GB': 'English (UK)', 'zh-Hans': '简体中文' };

export type Translate = (key: string, vars?: Record<string, string | number>) => string;

export function translate(locale: UiLocale, key: string, vars?: Record<string, string | number>): string {
  const raw = DICTIONARIES[locale]?.[key] ?? DICTIONARIES['en-GB'][key] ?? key;
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole));
}

export function makeT(locale: UiLocale): Translate {
  return (key, vars) => translate(locale, key, vars);
}

const LEVEL_KEYS: Record<LearnerLevel, string> = { 'pre-A1': 'levels.preA1', A1: 'levels.a1', A2: 'levels.a2', B1: 'levels.b1', B2: 'levels.b2', C1: 'levels.c1' };
const TENSE_KEYS_I18N: Record<TenseKey, string> = {
  'present-simple': 'tenses.presentSimple',
  'present-continuous': 'tenses.presentContinuous',
  'past-simple': 'tenses.pastSimple',
  'past-continuous': 'tenses.pastContinuous',
  future: 'tenses.future',
  'present-perfect': 'tenses.presentPerfect',
  mixed: 'tenses.mixed',
};
const SUBJECT_KEYS_I18N: Record<SubjectTheme, string> = {
  any: 'subjects.any', school: 'subjects.school', home: 'subjects.home', community: 'subjects.community', nature: 'subjects.nature',
  science: 'subjects.science', travel: 'subjects.travel', health: 'subjects.health', sports: 'subjects.sports',
};
const POS_KEYS_I18N: Record<PartOfSpeech, string> = {
  person: 'pos.person', thing: 'pos.thing', animal: 'pos.animal', place: 'pos.place', food: 'pos.food', verb: 'pos.verb',
  adjective: 'pos.adjective', abstract: 'pos.abstract', event: 'pos.event', phrase: 'pos.phrase',
};
const HINT_KEYS_I18N: Record<HintLanguage, string> = { none: 'hints.none', en: 'hints.en', 'zh-Hans': 'hints.zh' };
const PROVENANCE_KEYS_I18N: Record<CardProvenance, string> = {
  original: 'generate.provenanceOriginal', template: 'generate.provenanceTemplate', ai: 'generate.provenanceAi', manual: 'generate.provenanceManual',
};
const MODE_KEYS_I18N: Record<ActivityMode, { name: string; hint: string }> = {
  passage: { name: 'present.modePassage', hint: 'present.modePassageHint' },
  'vocab-cloze': { name: 'present.modeVocabCloze', hint: 'present.modeVocabClozeHint' },
  progressive: { name: 'present.modeProgressive', hint: 'present.modeProgressiveHint' },
  reconstruction: { name: 'present.modeReconstruction', hint: 'present.modeReconstructionHint' },
};

export const labelFor = {
  level: (t: Translate, level: LearnerLevel) => t(LEVEL_KEYS[level]),
  tense: (t: Translate, tense: TenseKey) => t(TENSE_KEYS_I18N[tense]),
  subject: (t: Translate, subject: SubjectTheme) => t(SUBJECT_KEYS_I18N[subject]),
  pos: (t: Translate, pos: PartOfSpeech) => t(POS_KEYS_I18N[pos]),
  hintLanguage: (t: Translate, hint: HintLanguage) => t(HINT_KEYS_I18N[hint]),
  provenance: (t: Translate, provenance: CardProvenance) => t(PROVENANCE_KEYS_I18N[provenance]),
  activityMode: (t: Translate, mode: ActivityMode) => t(MODE_KEYS_I18N[mode].name),
  activityHint: (t: Translate, mode: ActivityMode) => t(MODE_KEYS_I18N[mode].hint),
};
