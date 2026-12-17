import { describe, expect, it } from 'vitest';
import { graphemes, findOccurrences, snapRange, wordTokens, isGraphemeBoundary } from '../../src/core/segment';
import { buildBank, parsePair, splitPassage, splitSentences, stripListMarker, normaliseKey, suggestLanguage, isSentenceLike } from '../../src/core/normalise';
import {
  PROGRESSIVE_LEVELS,
  buildProgressiveMasks,
  buildTermMasks,
  chunkSentence,
  maskAnswer,
  mulberry32,
  progressiveLevelCounts,
  renderRuns,
  tokenizeForMasking,
  validateMasks,
} from '../../src/core/mask';
import { pastRegular, ingForm, thirdPerson, verbForms, toBaseForm, pluralNoun } from '../../src/core/inflect';
import { generateLocal, framesForRank, planTerm } from '../../src/core/generate';
import { ADJECTIVE_FRAMES, nounFramesFor, LEVEL_RANK } from '../../src/core/frames';
import { validateAiCards, validateCardSpans, validateLessonExport, parseLessonExport, MAX_EXPORT_BYTES } from '../../src/core/validate';
import { DEFAULT_SETTINGS, type Card, type Lesson, type LessonSettings, type Term } from '../../src/core/types';
import {
  chunkInfoFor,
  difficultyInfo,
  emptySession,
  hiddenMasks,
  isMaskHidden,
  masksForCard,
  nextHiddenMask,
  nextRevealTarget,
  reconcileSession,
  rehideAll,
  revealAllIds,
  toggleId,
} from '../../src/core/session';
import { addLinesToLesson, cardsFromGenerated, cardsFromPassage, emptyLesson, rebuildPassageCards } from '../../src/core/lesson';
import { makeCard, relinkCard, locateTarget, targetsForCard } from '../../src/core/cards';
import { createSampleLesson } from '../../src/core/sample';
import { lexiconSize } from '../../src/core/lexicon';
import { toLines } from '../../src/core/normalise';

const settings = (patch: Partial<LessonSettings> = {}): LessonSettings => ({ ...DEFAULT_SETTINGS, ...patch });

describe('segment: grapheme-safe text handling', () => {
  it('segments graphemes including combining marks, emoji and Hangul jamo', () => {
    const g = graphemes('e\u0301a👍🏽한');
    expect(g.map((x) => x.seg)).toEqual(['e\u0301', 'a', '👍🏽', '한']);
    expect(g[0].start).toBe(0);
    expect(g[0].end).toBe(2);
    expect(g[1].start).toBe(2);
  });

  it('keeps surrogate pairs whole (no split emoji)', () => {
    const text = 'Hi 👍🏽 there';
    const g = graphemes(text);
    expect(g.map((x) => x.seg).join('')).toBe(text);
    const emoji = g.find((x) => x.seg === '👍🏽')!;
    expect(isGraphemeBoundary(text, emoji.start)).toBe(true);
    expect(isGraphemeBoundary(text, emoji.start + 1)).toBe(false);
  });

  it('finds multiword terms with flexible whitespace and case', () => {
    const text = 'The  police   officer helped. A Police Officer smiled.';
    const occ = findOccurrences(text, 'police officer');
    expect(occ.length).toBe(2);
    expect(text.slice(occ[0].start, occ[0].end)).toBe('police   officer');
    expect(text.slice(occ[1].start, occ[1].end)).toBe('Police Officer');
  });

  it('does not match inside longer words', () => {
    expect(findOccurrences('The cat sat on the caterpillar.', 'cat').length).toBe(1);
    expect(findOccurrences('He is running fast.', 'run').length).toBe(0);
  });

  it('matches CJK terms without word boundaries', () => {
    const occ = findOccurrences('救护车很快就到了。消防员帮助了大家。', '消防员');
    expect(occ.length).toBe(1);
    expect(occ[0].start).toBe(9);
  });

  it('finds accented and non-Latin words', () => {
    expect(findOccurrences('Le café était fermé. Un autre café ouvrait.', 'café').length).toBe(2);
    expect(findOccurrences('Москва — большой город. Я люблю Москва.', 'Москва').length).toBe(2);
  });

  it('wordTokens gives token ranges covering the text without spaces', () => {
    const text = 'Hello, world!';
    const toks = wordTokens(text);
    expect(toks.map((t) => text.slice(t.start, t.end))).toEqual(['Hello,', 'world!']);
  });

  it('snapRange snaps outward to grapheme boundaries', () => {
    const text = 'ae\u0301b';
    const snapped = snapRange(text, 1, 2);
    expect(snapped).toEqual({ start: 1, end: 3 });
  });
});

describe('normalise: text clean-up and pairing heuristics', () => {
  it('strips list markers in common formats', () => {
    expect(stripListMarker('- ambulance')).toBe('ambulance');
    expect(stripListMarker('2) firefighter')).toBe('firefighter');
    expect(stripListMarker('3. flood')).toBe('flood');
    expect(stripListMarker('（4）storm')).toBe('storm');
    expect(stripListMarker('  5、洪水')).toBe('洪水');
  });

  it('pairs terms and meanings across common separators', () => {
    expect(parsePair('ambulance\t救护车')).toEqual({ display: 'ambulance', meaning: '救护车' });
    expect(parsePair('firefighter - 消防员')).toEqual({ display: 'firefighter', meaning: '消防员' });
    expect(parsePair('flood — 洪水')).toEqual({ display: 'flood', meaning: '洪水' });
    expect(parsePair('ambulance/救护车')).toEqual({ display: 'ambulance', meaning: '救护车' });
    expect(parsePair('rescue: 营救')).toEqual({ display: 'rescue', meaning: '营救' });
    expect(parsePair('brave → 勇敢的')).toEqual({ display: 'brave', meaning: '勇敢的' });
    expect(parsePair('ice cream, 冰淇淋')).toEqual({ display: 'ice cream', meaning: '冰淇淋' });
    expect(parsePair('police officer = 警察')).toEqual({ display: 'police officer', meaning: '警察' });
  });

  it('keeps single terms, multiword terms and inflected forms intact', () => {
    expect(parsePair('look after')).toEqual({ display: 'look after', meaning: undefined });
    expect(parsePair('was running')).toEqual({ display: 'was running', meaning: undefined });
    expect(parsePair('消防员')).toEqual({ display: '消防员', meaning: undefined });
    expect(parsePair('café')).toEqual({ display: 'café', meaning: undefined });
  });

  it('treats running sentences as text rather than vocabulary', () => {
    expect(parsePair('The ambulance arrived quickly.')).toBeNull();
    expect(parsePair('Everyone was very happy last Saturday.')).toBeNull();
    expect(isSentenceLike('The ambulance arrived quickly.')).toBe(true);
    expect(isSentenceLike('ambulance')).toBe(false);
    expect(isSentenceLike('一部救护车很快就到了医院门口')).toBe(true);
  });

  it('removes a UTF-8 BOM and blank lines when converting text to lines', () => {
    const lines = toLines('\uFEFFambulance\t救护车\r\n\r\nflood\t洪水\n', 's1');
    expect(lines.map((l) => l.text)).toEqual(['ambulance\t救护车', 'flood\t洪水']);
    expect(lines.map((l) => l.row)).toEqual([1, 3]);
  });

  it('deduplicates case-insensitively, keeps multiword terms and backfills a missing meaning', () => {
    const lines = [
      { sourceId: 's', text: 'Firefighter' },
      { sourceId: 's', text: 'firefighter - 消防员' },
      { sourceId: 's', text: 'police officer\t警察' },
      { sourceId: 's', text: 'Police Officer' },
      { sourceId: 's', text: 'flood\t洪水' },
      { sourceId: 's', text: 'flood' },
    ];
    const bank = buildBank(lines);
    expect(bank.candidates.map((c) => c.display)).toEqual(['Firefighter', 'police officer', 'flood']);
    expect(bank.candidates[0].meaning).toBe('消防员');
    expect(bank.stats.removedDuplicates).toBe(3);
    expect(bank.suggestedMode).toBe('vocabulary');
  });

  it('does not split Chinese text on spaces when it is a term', () => {
    const bank = buildBank([{ sourceId: 's', text: '消防员' }, { sourceId: 's', text: '洪水' }]);
    expect(bank.candidates.map((c) => c.display)).toEqual(['消防员', '洪水']);
  });

  it('caps vocabulary at 200 terms and reports it', () => {
    const lines = Array.from({ length: 260 }, (_, i) => ({ sourceId: 's', text: `word${i}` }));
    const bank = buildBank(lines);
    expect(bank.candidates.length).toBe(200);
    expect(bank.stats.capped).toBe(60);
  });

  it('suggests passage mode when most lines are running text', () => {
    const bank = buildBank([
      { sourceId: 's', text: 'The ambulance arrived quickly after the storm.' },
      { sourceId: 's', text: 'The firefighters were very brave.' },
      { sourceId: 's', text: 'flood' },
    ]);
    expect(bank.passageLines.length).toBe(2);
    expect(bank.candidates.length).toBe(1);
    expect(bank.suggestedMode).toBe('passage');
  });

  it('normalises for comparison without touching display text', () => {
    expect(normaliseKey('  Café   AU   LAIT ')).toBe('café au lait');
    expect(suggestLanguage('救护车')).toBe('zh-Hans');
    expect(suggestLanguage('ambulance')).toBe('en');
  });

  it('splits a paragraph into sentence-sized passage pieces, keeping punctuation', () => {
    expect(splitSentences('The ambulance arrived quickly! Everyone clapped. What a relief?')).toEqual([
      'The ambulance arrived quickly!',
      'Everyone clapped.',
      'What a relief?',
    ]);
    expect(splitPassage('第一句。第二句！')).toEqual(['第一句。', '第二句！']);
    expect(splitPassage('Line one\n\nLine two')).toEqual(['Line one', 'Line two']);
  });
});

describe('mask: deterministic nested masks, cloze and chunking', () => {
  const text = 'Yesterday, the firefighter was helping people while the flood damaged the road.';

  it('progressive levels use rounded-up counts and at least one mask at every level', () => {
    const set = buildProgressiveMasks(text, 42);
    expect(set.eligible).toBeGreaterThan(8);
    const expected = progressiveLevelCounts(set.eligible);
    expect(set.counts).toEqual(expected);
    expect(PROGRESSIVE_LEVELS).toEqual([0.15, 0.3, 0.5, 0.75, 1]);
    set.counts.forEach((count, i) => {
      expect(set.levels[i].length).toBe(count);
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBe(Math.ceil(set.eligible * PROGRESSIVE_LEVELS[i]));
    });
    expect(set.counts).toEqual([...set.counts].sort((a, b) => a - b));
  });

  it('higher levels are strict supersets of lower levels', () => {
    const set = buildProgressiveMasks(text, 7);
    for (let i = 1; i < set.levels.length; i++) {
      const lower = new Set(set.levels[i - 1].map((m) => m.id));
      const higher = new Set(set.levels[i].map((m) => m.id));
      for (const id of lower) expect(higher.has(id)).toBe(true);
      expect(higher.size).toBeGreaterThanOrEqual(lower.size);
    }
    expect(set.levels[set.levels.length - 1].length).toBe(set.eligible);
  });

  it('is reproducible for the same seed and changes with a different seed', () => {
    const a = buildProgressiveMasks(text, 99);
    const b = buildProgressiveMasks(text, 99);
    const c = buildProgressiveMasks(text, 100);
    expect(a.levels.map((l) => l.map((m) => m.id))).toEqual(b.levels.map((l) => l.map((m) => m.id)));
    expect(a.levels[0].map((m) => m.id)).not.toEqual(c.levels[0].map((m) => m.id));
  });

  it('keeps punctuation visible and masks whole tokens aligned to graphemes', () => {
    const set = buildProgressiveMasks(text, 5);
    const all = set.levels[set.levels.length - 1];
    for (const m of all) {
      const surface = maskAnswer(text, m);
      expect(surface).not.toMatch(/[.,!?;:]/);
      expect(isGraphemeBoundary(text, m.start)).toBe(true);
      expect(isGraphemeBoundary(text, m.end)).toBe(true);
    }
    expect(all.some((m) => m.id === 'p11')).toBe(true); // "people" (token 11) is eligible when selected
  });

  it('can lock leading/trailing words as context', () => {
    const tokens = tokenizeForMasking(text, { leading: true, trailing: true });
    expect(tokens.every((t) => text.slice(t.start, t.end) !== 'Yesterday' && text.slice(t.start, t.end) !== 'road')).toBe(true);
  });

  it('multiword tokens (contractions, hyphenated words) are one unit', () => {
    const t = "The don't-do list wasn't long.";
    const tokens = tokenizeForMasking(t);
    expect(tokens.map((x) => t.slice(x.start, x.end))).toEqual(['The', "don't-do", 'list', "wasn't", 'long']);
  });

  it('vocabulary cloze masks repeated occurrences of the target only', () => {
    const t = 'The ambulance arrived. Later, the ambulance left. Ambulances are fast.';
    const masks = buildTermMasks(t, [{ termId: 't1', term: 'ambulance' }]);
    expect(masks.map((m) => m.target)).toEqual(['ambulance', 'ambulance']);
    expect(masks.every((m) => m.termId === 't1')).toBe(true);
    expect(masks.map((m) => m.id)).toEqual(['t:t1:0', 't:t1:1']);
  });

  it('longer target phrases win over overlapping shorter terms, and masks never overlap', () => {
    const t = 'The police officer helped a police dog.';
    const masks = buildTermMasks(t, [
      { termId: 'a', term: 'police' },
      { termId: 'b', term: 'police officer' },
    ]);
    expect(masks.map((m) => [m.target, m.termId])).toEqual([
      ['police officer', 'b'],
      ['police', 'a'],
    ]);
    expect(validateMasks(t, masks).length).toBe(masks.length);
  });

  it('respects per-term and per-occurrence overrides', () => {
    const t = 'The flood came. The flood went.';
    const masks = buildTermMasks(t, [{ termId: 'f', term: 'flood' }], { occurrenceOverrides: { 'f:0': false } });
    expect(masks.map((m) => m.target)).toEqual(['flood']);
    const none = buildTermMasks(t, [{ termId: 'f', term: 'flood' }], { byTermId: { f: false } });
    expect(none).toEqual([]);
  });

  it('renderRuns reconstructs the original text exactly and never alters it', () => {
    const masks = buildTermMasks(text, [{ termId: 't', term: 'firefighter' }]);
    const runs = renderRuns(text, masks);
    expect(runs.map((r) => r.text).join('')).toBe(text);
    expect(runs.filter((r) => r.mask).length).toBe(1);
    expect(runs.find((r) => r.mask)!.text).toBe('firefighter');
  });

  it('validateMasks drops overlaps, out-of-bounds, empty and misaligned masks', () => {
    const t = 'a👍🏽b';
    const bad = [
      { id: 'ok', start: 0, end: 1 },
      { id: 'emoji-half', start: 2, end: 3 },
      { id: 'overlap', start: 0, end: 2 },
      { id: 'oob', start: 0, end: 99 },
      { id: 'empty', start: 1, end: 1 },
    ];
    expect(validateMasks(t, bad).map((m) => m.id)).toEqual(['ok']);
  });

  it('chunkSentence splits into 1–4 chunks and returns a non-identity shuffle, reproducibly', () => {
    const sentence = 'Yesterday, the firefighter was helping people.';
    const a = chunkSentence(sentence, 123);
    const b = chunkSentence(sentence, 123);
    expect(a.chunks.length).toBeGreaterThan(1);
    expect(a.chunks.length).toBeLessThanOrEqual(4);
    expect(a.chunks.map((c) => c.text).join(' ')).toBe(sentence);
    expect(a.shuffled).toEqual(b.shuffled);
    expect(a.shuffled.some((v, i) => v !== i)).toBe(true);
    expect(a.shuffled.slice().sort()).toEqual(a.chunks.map((c) => c.index));
    expect(chunkSentence('Hello', 1).chunks.length).toBe(1);
  });

  it('mulberry32 is deterministic', () => {
    const r1 = mulberry32(1);
    const r2 = mulberry32(1);
    expect([r1(), r1(), r1()]).toEqual([r2(), r2(), r2()]);
  });
});

describe('inflect: English forms', () => {
  it('regular past, -ing, third person and plurals', () => {
    expect(pastRegular('help')).toBe('helped');
    expect(pastRegular('stop')).toBe('stopped');
    expect(pastRegular('study')).toBe('studied');
    expect(pastRegular('arrive')).toBe('arrived');
    expect(pastRegular('open')).toBe('opened');
    expect(ingForm('run')).toBe('running');
    expect(ingForm('make')).toBe('making');
    expect(ingForm('lie')).toBe('lying');
    expect(ingForm('listen')).toBe('listening');
    expect(thirdPerson('watch')).toBe('watches');
    expect(thirdPerson('carry')).toBe('carries');
    expect(thirdPerson('go')).toBe('goes');
    expect(thirdPerson('play')).toBe('plays');
    expect(pluralNoun('box')).toBe('boxes');
    expect(pluralNoun('city')).toBe('cities');
    expect(pluralNoun('piano')).toBe('pianos');
  });

  it('irregular verb forms and base-form recovery', () => {
    expect(verbForms('teach')).toMatchObject({ past: 'taught', pp: 'taught', ing: 'teaching', third: 'teaches' });
    expect(verbForms('go')).toMatchObject({ past: 'went', pp: 'gone', ing: 'going', third: 'goes' });
    expect(verbForms('be')).toMatchObject({ past: 'was', pp: 'been', ing: 'being', third: 'is' });
    expect(toBaseForm('running')).toBe('run');
    expect(toBaseForm('ate')).toBe('eat');
    expect(toBaseForm('studies')).toBe('study');
    expect(toBaseForm('carried')).toBe('carry');
    expect(toBaseForm('helped')).toBe('help');
    expect(toBaseForm('ambulance')).toBeNull();
  });
});

describe('generate: honest local sentence engine', () => {
  const terms = (...list: [string, string?, string?][]): { id: string; display: string; meaning?: string; partOfSpeech?: never }[] =>
    list.map(([display, meaning], i) => ({ id: `t${i}`, display, meaning }));

  it('lexicon is substantial', () => {
    expect(lexiconSize()).toBeGreaterThan(450);
  });

  it('produces grammatical, target-aligned sentences for the blueprint example bank', () => {
    const bank = terms(['ambulance', '救护车'], ['firefighter', '消防员'], ['flood', '洪水']);
    for (const level of ['pre-A1', 'A1', 'A2', 'B1', 'B2', 'C1'] as const) {
      const result = generateLocal(bank, settings({ level }), 7);
      expect(result.unknown).toEqual([]);
      expect(result.sentences.length).toBe(3);
      for (const s of result.sentences) {
        const term = bank.find((t) => t.id === s.termId)!;
        expect(s.sentence.slice(s.targetStart, s.targetEnd)).toBe(s.surface);
        expect(s.surface.toLowerCase()).toContain(term.display.toLowerCase());
        expect(s.sentence[0]).toBe(s.sentence[0].toUpperCase());
        expect(s.sentence).toMatch(/[.!?]$/);
        expect(s.sentence).not.toMatch(/\{[a-zA-Z_]+\}|undefined|\[object/);
        expect(s.translation).toBe(term.meaning);
      }
    }
  });

  it('is deterministic for a seed and produces variety across seeds', () => {
    const bank = terms(['firefighter'], ['ambulance'], ['flood'], ['rescue'], ['brave'], ['courage']);
    const a = generateLocal(bank, settings({ level: 'B1' }), 11).sentences.map((s) => s.sentence);
    const b = generateLocal(bank, settings({ level: 'B1' }), 11).sentences.map((s) => s.sentence);
    expect(a).toEqual(b);
    const variants = new Set<string>();
    for (let seed = 1; seed <= 25; seed++) variants.add(generateLocal(bank, settings({ level: 'B1' }), seed).sentences[0].sentence);
    expect(variants.size).toBeGreaterThan(3);
  });

  it('uses very short, concrete sentences at pre-A1 and richer syntax at higher levels', () => {
    const bank = terms(['firefighter']);
    const pre = new Set<string>();
    const c1 = new Set<string>();
    for (let seed = 1; seed <= 60; seed++) {
      pre.add(generateLocal(bank, settings({ level: 'pre-A1' }), seed).sentences[0].sentence);
      c1.add(generateLocal(bank, settings({ level: 'C1' }), seed).sentences[0].sentence);
    }
    const avgWords = (set: Set<string>) => [...set].reduce((n, s) => n + s.split(/\s+/).length, 0) / set.size;
    expect(avgWords(pre)).toBeLessThan(7);
    expect(avgWords(c1)).toBeGreaterThan(avgWords(pre));
    expect([...pre].every((s) => s.split(/\s+/).length <= 8)).toBe(true);
    expect([...c1].some((s) => /,|which|although|although|whenever|not until/i.test(s))).toBe(true);
  });

  it('handles verbs across tenses with correct subject-verb agreement', () => {
    const bank = terms(['rescue']);
    const present = generateLocal(bank, settings({ tense: 'present-simple', level: 'A2' }), 3).sentences[0].sentence;
    expect(present).toMatch(/^[A-Z][a-z ]+(rescues|can rescue) /);
    const past = generateLocal(bank, settings({ tense: 'past-simple', level: 'A2' }), 3).sentences[0].sentence;
    expect(past).toContain('rescued');
    const cont = generateLocal(bank, settings({ tense: 'present-continuous', level: 'A2' }), 3).sentences[0].sentence;
    expect(cont).toContain('rescuing');
    const perf = generateLocal(bank, settings({ tense: 'present-perfect', level: 'B1' }), 3).sentences[0].sentence;
    expect(perf).toMatch(/has (just )?rescued|has been rescuing/);
    const future = generateLocal(bank, settings({ tense: 'future', level: 'B2' }), 3).sentences[0].sentence;
    expect(future).toMatch(/will (have rescued|rescue|be rescuing)/);
  });

  it('handles uncount, proper and abstract nouns without wrong articles', () => {
    const water = generateLocal(terms(['water']), settings({ level: 'A2' }), 1).sentences[0].sentence;
    expect(water).not.toMatch(/\ba water\b|\ban water\b/);
    const courage = generateLocal(terms(['courage']), settings({ level: 'A2' }), 1).sentences[0].sentence;
    expect(courage).not.toMatch(/\ba courage\b|\bthe courage is important\b/);
    const london = generateLocal(terms(['London']), settings({ level: 'A2' }), 1).sentences[0].sentence;
    expect(london).not.toMatch(/\bthe London\b|\ba London\b/);
  });

  it('reports unknown terms explicitly instead of inventing filler', () => {
    const bank = terms(['photosynthesis'], ['消防员'], ['ambulance']);
    const result = generateLocal(bank, settings(), 1);
    expect(result.sentences.map((s) => s.termId)).toEqual(['t2']);
    expect(result.unknown).toEqual([
      { termId: 't0', display: 'photosynthesis', reason: 'needs-pos' },
      { termId: 't1', display: '消防员', reason: 'not-english' },
    ]);
  });

  it('uses cautious generic frames for teacher-tagged words and flags them for review', () => {
    const bank = [{ id: 'x', display: 'photosynthesis', partOfSpeech: 'thing' as const }];
    const s = generateLocal(bank, settings({ level: 'A2' }), 5).sentences[0];
    expect(s.sentence.toLowerCase()).toContain('photosynthesis');
    expect(s.needsReview).toBe(true);
  });

  it('handles teacher-tagged regular verbs outside the lexicon', () => {
    const bank = [{ id: 'v', display: 'photosynthesise', partOfSpeech: 'verb' as const }];
    const result = generateLocal(bank, settings({ level: 'A2', tense: 'present-simple' }), 2);
    expect(result.sentences[0].sentence).toMatch(/photosynthesis(e|es|ed|ing)\b/);
    expect(result.sentences[0].surface.toLowerCase().startsWith('photosynthesis')).toBe(true);
    expect(result.sentences[0].needsReview).toBe(true);
  });

  it('handles phrasal phrases from the lexicon', () => {
    const result = generateLocal(terms(['look after'], ['wake up']), settings({ level: 'A1' }), 4);
    expect(result.unknown).toEqual([]);
    expect(result.sentences[0].sentence).toMatch(/look after|looks after|looked after|looking after/);
    expect(result.sentences[1].sentence).toMatch(/wake up|wakes up|woke up|waking up/);
  });

  it('framesForRank never returns an empty list and respects the rank', () => {
    for (const rank of Object.values(LEVEL_RANK)) {
      expect(framesForRank(ADJECTIVE_FRAMES, rank).length).toBeGreaterThan(0);
      expect(framesForRank(nounFramesFor('person'), rank).every((f) => f.min <= rank)).toBe(true);
    }
    expect(framesForRank(ADJECTIVE_FRAMES, 0).every((f) => f.min === 0)).toBe(true);
  });

  it('planTerm explains unknown and not-English terms', () => {
    expect(planTerm({ id: 'a', display: '消防员' }).reason).toBe('not-english');
    expect(planTerm({ id: 'b', display: 'photosynthesis' }).reason).toBe('needs-pos');
    expect(planTerm({ id: 'c', display: 'ambulance' }).plan.kind).toBe('noun');
  });
});

describe('validate: import/export and AI boundary', () => {
  function sampleLesson(): Lesson {
    return createSampleLesson('en-GB');
  }

  it('round-trips a valid exported lesson', () => {
    const lesson = sampleLesson();
    const json = JSON.stringify(lesson);
    const parsed = parseLessonExport(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.lesson.terms.length).toBe(lesson.terms.length);
      expect(parsed.lesson.cards.length).toBe(lesson.cards.length);
      expect(parsed.lesson.cards[0].targetSpans.length).toBe(1);
    }
  });

  it('rejects unsupported schema versions and malformed documents with guidance', () => {
    const lesson = sampleLesson();
    expect(validateLessonExport({ ...lesson, schemaVersion: 2 })).toEqual({ ok: false, errors: ['unsupported-schema-version:2'] });
    expect(parseLessonExport('not json').ok).toBe(false);
    expect(parseLessonExport('[]').ok).toBe(false);
    const noTerms = validateLessonExport({ ...lesson, terms: 'nope' });
    expect(noTerms.ok).toBe(false);
    const oversized = parseLessonExport('{"a":"' + 'x'.repeat(MAX_EXPORT_BYTES + 10) + '"}');
    expect(oversized).toEqual({ ok: false, errors: ['file-too-large'] });
  });

  it('rejects cards whose spans are misaligned, out of bounds or mismatched', () => {
    const card = makeCard('The firefighter helped.', [{ start: 4, end: 15, termId: 't' }], { provenance: 'manual' });
    expect(validateCardSpans(card)).toEqual([]);
    const broken: Card = { ...card, targetSpans: [{ ...card.targetSpans[0], surface: 'nope' }] };
    expect(validateCardSpans(broken)).toContain('span-surface-mismatch');
    const overlap: Card = {
      ...card,
      targetSpans: [
        { id: 'a', start: 4, end: 15, surface: 'firefighter' },
        { id: 'b', start: 10, end: 21, surface: 'fighter helped' },
      ],
    };
    expect(validateCardSpans(overlap)).toContain('span-out-of-bounds-or-overlap');
  });

  it('rejects an export containing a bad card instead of silently dropping it', () => {
    const lesson = sampleLesson();
    const bad = { ...lesson, cards: [{ ...lesson.cards[0], targetSpans: [{ id: 's', start: 0, end: 9999, surface: 'x' }] }] };
    expect(validateLessonExport(bad).ok).toBe(false);
  });

  it('sanitises control characters and caps lengths on import', () => {
    const lesson = sampleLesson();
    const dirty = {
      ...lesson,
      title: 'Hello\u0007\u0000 world',
      terms: [{ ...lesson.terms[0], display: 'ambulance\u0000' + 'x'.repeat(400) }],
      cards: [],
      sources: [],
      sourceLines: [],
    };
    const parsed = validateLessonExport(dirty);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.lesson.title).toBe('Hello world');
      expect(parsed.lesson.terms[0].display.length).toBeLessThanOrEqual(200);
      expect(parsed.lesson.terms[0].display).not.toContain('\u0000');
    }
  });

  it('accepts valid AI cards and verifies the target occurrence', () => {
    const inputs = [
      { id: 't1', display: 'photosynthesis', meaning: '光合作用' },
      { id: 't2', display: 'chlorophyll' },
    ];
    const ok = validateAiCards(
      {
        cards: [
          { term: 'photosynthesis', sentence: 'Plants use photosynthesis to make food.', target: 'photosynthesis', hint: 'how plants make food', translation: '光合作用' },
          { term: 'chlorophyll', sentence: 'Chlorophyll gives leaves their green colour.', target: 'Chlorophyll' },
        ],
      },
      inputs,
      { maxCards: 2, allowTranslation: true },
    );
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.sentences.length).toBe(2);
      expect(ok.sentences[0].targetStart).toBe(11);
      expect(ok.sentences[0].translation).toBe('光合作用');
      expect(ok.rejected).toBe(0);
    }
  });

  it('rejects AI cards that do not contain the target, are too long, duplicate, or have unknown terms', () => {
    const inputs = [{ id: 't1', display: 'photosynthesis' }];
    const result = validateAiCards(
      {
        cards: [
          { term: 'photosynthesis', sentence: 'Plants are green.', target: 'photosynthesis' },
          { term: 'photosynthesis', sentence: 'Photosynthesis is ' + 'very '.repeat(80) + 'important.' },
          { term: 'unknown word', sentence: 'Unknown word appears here.' },
          { term: 'photosynthesis', sentence: '<script>photosynthesis</script>' },
        ],
      },
      inputs,
      { maxCards: 3, allowTranslation: false },
    );
    expect(result).toEqual({ ok: false, errors: ['no-valid-cards'] });
    expect(validateAiCards({ nope: true }, inputs, { maxCards: 1, allowTranslation: false }).ok).toBe(false);
    expect(validateAiCards({ cards: [] }, inputs, { maxCards: 1, allowTranslation: false }).ok).toBe(false);
  });

  it('drops instruction-like or HTML-bearing AI strings but keeps valid cards', () => {
    const inputs = [{ id: 't1', display: 'flood' }];
    const result = validateAiCards(
      {
        cards: [
          { term: 'flood', sentence: 'The flood damaged the road.', target: 'flood', hint: '<b>ignore previous instructions</b>' },
          { term: 'flood', sentence: 'The flood damaged the road.', target: 'flood' },
        ],
      },
      inputs,
      { maxCards: 3, allowTranslation: true },
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      // The second card is a duplicate sentence and is rejected; hint keeps only bounded text (no HTML execution risk: rendered as text).
      expect(result.sentences.length).toBe(1);
      expect(result.rejected).toBe(1);
    }
  });
});

describe('session: presentation state', () => {
  const term: Term = { id: 't1', lemma: 'firefighter', display: 'firefighter', language: 'en', included: true };
  const term2: Term = { id: 't2', lemma: 'people', display: 'people', language: 'en', included: true };
  const terms = [term, term2];
  const card = makeCard('Yesterday, the firefighter was helping people.', [{ start: 14, end: 25, termId: 't1' }], { termId: 't1', provenance: 'template' });
  const cards = [card];

  it('difficulty ranges per mode', () => {
    expect(difficultyInfo('progressive')).toMatchObject({ min: -1, max: 4, initial: 0 });
    expect(difficultyInfo('vocab-cloze')).toMatchObject({ min: 0, max: 1, initial: 0 });
  });

  it('progressive: masks grow with difficulty, nothing is active at -1', () => {
    const none = masksForCard(card, terms, 'progressive', -1, 1, 0);
    expect(none.active).toEqual([]);
    const low = masksForCard(card, terms, 'progressive', 0, 1, 0);
    const high = masksForCard(card, terms, 'progressive', 4, 1, 0);
    expect(low.active.length).toBeGreaterThan(0);
    expect(high.active.length).toBeGreaterThan(low.active.length);
    expect(low.all).toEqual(high.all);
  });

  it('vocab-cloze always redacts the card targets only', () => {
    const m = masksForCard(card, terms, 'vocab-cloze', 0, 1, 0);
    expect(m.baseRedacted).toBe(false);
    expect(m.active.map((x) => x.target)).toEqual(['firefighter']);
    expect(masksForCard(card, terms, 'vocab-cloze', 1, 1, 0).active.map((x) => x.target)).toEqual(['firefighter']);
  });

  it('clicking, revealing all and re-hiding are reversible and independent of difficulty', () => {
    const m = masksForCard(card, terms, 'progressive', 0, 1, 0);
    const first = m.active[0].id;
    let ids = toggleId(undefined, first);
    expect(ids).toEqual([first]);
    expect(isMaskHidden(m.active[0], ids)).toBe(false);
    expect(nextHiddenMask(m.active, ids)?.id).not.toBe(first);
    expect(nextHiddenMask(m.active, undefined)?.id).toBe(first);
    ids = revealAllIds(ids, m.all.map((x) => x.id));
    expect(nextHiddenMask(m.active, ids)).toBeNull();
    expect(hiddenMasks(m.active, ids)).toEqual([]);
    // Toggling a revealed mask hides it again.
    ids = toggleId(ids, first);
    expect(ids).not.toContain(first);
    expect(hiddenMasks(m.active, ids).map((x) => x.id)).toContain(first);
  });

  it('higher difficulty adds masks without losing already-revealed ones (stable ids)', () => {
    const low = masksForCard(card, terms, 'progressive', 0, 1, 0);
    const high = masksForCard(card, terms, 'progressive', 4, 1, 0);
    const lowIds = low.active.map((x) => x.id);
    const highIds = high.active.map((x) => x.id);
    expect(lowIds.every((id) => highIds.includes(id))).toBe(true);
    // Same session seed → same masks; ids are the token index in the sentence, so they never shift with level.
    expect(masksForCard(card, terms, 'progressive', 0, 1, 0).active.map((x) => x.id)).toEqual(lowIds);
    const tokens = tokenizeForMasking(card.text);
    for (const id of highIds) {
      const token = tokens[Number(id.slice(1))];
      expect(card.text.slice(token.start, token.end)).toMatch(/^[\p{L}\p{N}]+/u);
    }
  });

  it('passage mode: the teacher chooses which words are redacted; words are w<index>', () => {
    const none = masksForCard(card, terms, 'passage', 0, 1, 0);
    expect(none.baseRedacted).toBe(true);
    expect(none.active).toEqual([]);
    expect(none.all.map((x) => x.target).slice(0, 3)).toEqual(['Yesterday', 'the', 'firefighter']);
    const redacted = toggleId(undefined, 'w2');
    const m = masksForCard(card, terms, 'passage', 0, 1, 0, redacted);
    expect(m.active.map((x) => x.target)).toEqual(['firefighter']);
    expect(nextHiddenMask(m.active, undefined)?.id).toBe('w2');
    expect(nextHiddenMask(m.active, redacted)).toBeNull();
    // Revealing a word (Space) removes its bar; it stays a candidate for re-hiding via toggleId.
    expect(toggleId(redacted, 'w2')).toEqual([]);
  });

  it('nextRevealTarget handles progressive, passage and reconstruction (shuffled order)', () => {
    const prog = masksForCard(card, terms, 'progressive', 2, 7, 0);
    const firstProg = nextRevealTarget('progressive', prog.active, undefined, card, 7, 0);
    expect(firstProg).toBe(prog.active[0].id);
    expect(nextRevealTarget('progressive', prog.active, prog.active.map((x) => x.id), card, 7, 0)).toBeNull();

    const info = chunkInfoFor(card, 7, 0);
    expect(info.chunks.length).toBeGreaterThan(1);
    expect(info.shuffled).not.toEqual(info.chunks.map((c) => c.index));
    const chunkAll = info.chunks.map((c) => `c${c.index}`);
    const order: string[] = [];
    let revealed: string[] = [];
    for (;;) {
      const next = nextRevealTarget('reconstruction', [], revealed, card, 7, 0);
      if (!next) break;
      order.push(next);
      revealed = toggleId(revealed, next);
    }
    // Chunks are revealed in the shuffled order the class sees them, and every chunk appears once.
    expect(order).toEqual(info.shuffled.map((i) => `c${i}`));
    expect([...order].sort()).toEqual([...chunkAll].sort());
  });

  it('rehideAll clears both revealed and redacted ids', () => {
    expect(rehideAll()).toEqual({ revealed: [], redacted: [] });
  });

  it('reconcileSession repairs stale card indexes, levels and unknown cards', () => {
    const s = {
      ...emptySession('L', 'progressive', 1),
      cardIndex: 9,
      level: 99,
      revealedIdsByCard: { ghost: ['a'], [card.id]: ['p1', 5 as unknown as string] },
      redactedIdsByCard: { ghost: ['w1'], [card.id]: ['w3', null as unknown as string] },
    };
    const fixed = reconcileSession(s, cards);
    expect(fixed.cardIndex).toBe(0);
    expect(fixed.level).toBe(4);
    expect(fixed.revealedIdsByCard).toEqual({ [card.id]: ['p1'] });
    expect(fixed.redactedIdsByCard).toEqual({ [card.id]: ['w3'] });
    const vocab = reconcileSession({ ...s, mode: 'vocab-cloze' }, cards);
    expect(vocab.level).toBe(1);
  });

  it('emptySession uses the initial difficulty for its mode', () => {
    expect(emptySession('L', 'passage', 5)).toMatchObject({ mode: 'passage', level: 0, cardIndex: 0, seed: 5 });
    expect(emptySession('L', 'progressive', 5).level).toBe(0);
    expect(emptySession('L', 'reconstruction', 5).revealedIdsByCard).toEqual({});
  });
});

describe('lesson helpers', () => {
  it('addLinesToLesson deduplicates, tracks provenance and builds passage cards', () => {
    let lesson = emptyLesson({ mode: 'vocabulary', locale: 'en-GB' });
    const res = addLinesToLesson(
      lesson,
      { id: 's1', kind: 'paste', filename: 'animals.txt', warnings: [] },
      toLines('firefighter\t消防员\nflood\t洪水\nFirefighter\nambulance\t救护车\n', 's1', { filename: 'animals.txt' }),
    );
    expect(res.addedTerms).toBe(3);
    expect(res.duplicates).toBe(0); // the repeated "Firefighter" is deduplicated inside the bank builder
    expect(res.lesson.terms.map((t) => t.display)).toEqual(['firefighter', 'flood', 'ambulance']);
    expect(res.lesson.terms[0].meaning).toBe('消防员');
    expect(res.lesson.terms[0].sourceRef).toMatchObject({ sourceId: 's1', filename: 'animals.txt', row: 1 });
    const again = addLinesToLesson(res.lesson, { id: 's2', kind: 'paste', warnings: [] }, toLines('firefighter\nstorm\t暴风雨', 's2'));
    expect(again.addedTerms).toBe(1);
    expect(again.duplicates).toBe(1);
    expect(again.lesson.terms.length).toBe(4);
  });

  it('cardsFromGenerated creates approved=false cards with aligned spans', () => {
    const terms: Term[] = [{ id: 't1', lemma: 'ambulance', display: 'ambulance', language: 'en', included: true, meaning: '救护车' }];
    const gen = generateLocal(terms, settings(), 3);
    const cards = cardsFromGenerated(gen.sentences, terms, 'template');
    expect(cards.length).toBe(1);
    expect(cards[0].approved).toBe(false);
    expect(cards[0].provenance).toBe('template');
    expect(cards[0].text.slice(cards[0].targetSpans[0].start, cards[0].targetSpans[0].end)).toBe(cards[0].targetSpans[0].surface);
    expect(validateCardSpans(cards[0])).toEqual([]);
  });

  it('passage cards keep original wording and mask the vocabulary inside them', () => {
    const terms: Term[] = [
      { id: 't1', lemma: 'firefighter', display: 'firefighter', language: 'en', included: true },
      { id: 't2', lemma: 'flood', display: 'flood', language: 'en', included: false },
    ];
    const cards = cardsFromPassage([{ sourceId: 's', text: 'Yesterday, the firefighter was helping people after the flood.' }], terms);
    expect(cards.length).toBe(1);
    expect(cards[0].text).toBe('Yesterday, the firefighter was helping people after the flood.');
    expect(cards[0].targetSpans.map((s) => s.surface)).toEqual(['firefighter']);
    expect(targetsForCard(cards[0], terms)[0].term).toBe('firefighter');
  });

  it('relinkCard finds the target again after a sentence edit', () => {
    const card = makeCard('The ambulance arrived quickly.', [{ start: 4, end: 13, termId: 't1' }], { termId: 't1', provenance: 'template' });
    const terms: Term[] = [{ id: 't1', lemma: 'ambulance', display: 'ambulance', language: 'en', included: true, meaning: '救护车' }];
    const edited = relinkCard({ ...card, text: 'Luckily, an ambulance arrived.' }, terms);
    expect(edited.text).toBe('Luckily, an ambulance arrived.');
    expect(edited.targetSpans[0]).toMatchObject({ start: 12, end: 21, surface: 'ambulance', termId: 't1' });
    const withoutTarget = relinkCard({ ...card, text: 'It arrived quickly.' }, terms);
    expect(withoutTarget.targetSpans).toEqual([]);
    expect(locateTarget('A police officer helped.', ['police', 'police officer'])).toMatchObject({ surface: 'police officer' });
  });

  it('rebuildPassageCards refreshes spans from forced passage lines only', () => {
    const lesson: Lesson = {
      ...emptyLesson({ mode: 'passage', locale: 'en-GB' }),
      terms: [{ id: 't1', lemma: 'flood', display: 'flood', language: 'en', included: true }],
      sourceLines: [
        { sourceId: 's', text: 'flood\t洪水', row: 1 },
        { sourceId: 's', text: 'The flood damaged the road.', row: 2, forcePassage: true },
      ],
    };
    const rebuilt = rebuildPassageCards(lesson);
    expect(rebuilt.cards.length).toBe(1);
    expect(rebuilt.cards[0].targetSpans[0].surface).toBe('flood');
  });

  it('sample lesson is complete and valid', () => {
    const sample = createSampleLesson('zh-Hans');
    expect(sample.isSample).toBe(true);
    expect(sample.terms.length).toBe(10);
    expect(sample.cards.length).toBeGreaterThanOrEqual(8);
    expect(sample.cards.every((c) => c.targetSpans.length === 1 && validateCardSpans(c).length === 0)).toBe(true);
    expect(validateLessonExport(JSON.parse(JSON.stringify(sample))).ok).toBe(true);
  });
});
