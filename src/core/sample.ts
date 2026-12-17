/**
 * The clearly-labelled sample lesson (blueprint §03: "Sample lesson is clearly labelled and optional").
 * Uses the blueprint's example bank and is generated with the local engine so it works without a network.
 */
import { cardsFromGenerated } from './lesson';
import { generateLocal } from './generate';
import { emptyLesson, nowIso } from './lesson';
import { newId } from './ids';
import type { Lesson, PartOfSpeech, Term, UiLocale } from './types';

const SAMPLE: { display: string; meaning: string; pos: PartOfSpeech }[] = [
  { display: 'ambulance', meaning: '救护车', pos: 'thing' },
  { display: 'firefighter', meaning: '消防员', pos: 'person' },
  { display: 'flood', meaning: '洪水', pos: 'event' },
  { display: 'rescue', meaning: '营救', pos: 'verb' },
  { display: 'brave', meaning: '勇敢的', pos: 'adjective' },
  { display: 'neighbour', meaning: '邻居', pos: 'person' },
  { display: 'storm', meaning: '暴风雨', pos: 'event' },
  { display: 'courage', meaning: '勇气', pos: 'abstract' },
  { display: 'volunteer', meaning: '志愿者', pos: 'person' },
  { display: 'torch', meaning: '手电筒', pos: 'thing' },
];

export const SAMPLE_SEED = 20261217;

export function createSampleLesson(locale: UiLocale): Lesson {
  const title = locale === 'zh-Hans' ? '紧急救援词汇（示例）' : 'Emergency words (example)';
  const base = emptyLesson({ mode: 'vocabulary', locale, title, isSample: true });
  const sourceId = newId('src');
  const text = SAMPLE.map((s) => `${s.display}\t${s.meaning}`).join('\n');
  const terms: Term[] = SAMPLE.map((s) => ({
    id: newId('term'),
    lemma: s.display.toLowerCase(),
    display: s.display,
    meaning: s.meaning,
    language: 'zh-Hans',
    partOfSpeech: s.pos,
    included: true,
    sourceRef: { sourceId, filename: 'sample-lesson.txt' },
  }));
  const generated = generateLocal(
    terms.map((t) => ({ id: t.id, display: t.display, meaning: t.meaning, partOfSpeech: t.partOfSpeech })),
    { ...base.settings, level: 'A1', tense: 'mixed', hintLanguage: 'zh-Hans' },
    SAMPLE_SEED,
  );
  const cards = cardsFromGenerated(generated.sentences, terms, 'template').map((c) => ({ ...c, approved: true }));
  const now = nowIso();
  return {
    ...base,
    sourceIds: [sourceId],
    sources: [
      {
        id: sourceId,
        kind: 'sample',
        filename: 'sample-lesson.txt',
        extractedText: text,
        warnings: [],
      },
    ],
    sourceLines: SAMPLE.map((s, i) => ({ sourceId, filename: 'sample-lesson.txt', row: i + 1, text: `${s.display}\t${s.meaning}` })),
    contentLanguage: 'en',
    terms,
    cards,
    settings: { ...base.settings, hintLanguage: 'zh-Hans' },
    createdAt: now,
    updatedAt: now,
  };
}
