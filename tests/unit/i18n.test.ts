import { describe, expect, it } from 'vitest';
import { DICTIONARIES, LOCALES, labelFor, makeT, translate } from '../../src/i18n';
import { ACTIVITY_MODES, LEARNER_LEVELS, SUBJECT_THEMES, TENSE_KEYS } from '../../src/core/types';

describe('i18n dictionaries', () => {
  it('English and Simplified Chinese have exactly the same keys', () => {
    const en = Object.keys(DICTIONARIES['en-GB']).sort();
    const zh = Object.keys(DICTIONARIES['zh-Hans']).sort();
    expect(zh).toEqual(en);
  });

  it('has no empty strings and keeps interpolation placeholders identical across locales', () => {
    for (const key of Object.keys(DICTIONARIES['en-GB'])) {
      const vars = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(',');
      for (const locale of LOCALES) {
        const value = DICTIONARIES[locale][key];
        expect(value.trim().length, `${locale}:${key}`).toBeGreaterThan(0);
      }
      expect(vars(DICTIONARIES['zh-Hans'][key]), key).toBe(vars(DICTIONARIES['en-GB'][key]));
    }
  });

  it('translates, interpolates and falls back to English then to the key', () => {
    expect(makeT('en-GB')('start.terms', { count: 5 })).toBe('5 terms');
    expect(makeT('zh-Hans')('start.terms', { count: 5 })).toBe('5 个词');
    expect(translate('zh-Hans', 'no.such.key')).toBe('no.such.key');
    expect(translate('en-GB', 'review.duplicatesRemoved', { count: 2 })).toBe('2 duplicates removed');
  });

  it('has labels for every enum value the interface can render', () => {
    const t = makeT('en-GB');
    for (const level of LEARNER_LEVELS) expect(labelFor.level(t, level)).not.toMatch(/^levels\./);
    for (const tense of TENSE_KEYS) expect(labelFor.tense(t, tense)).not.toMatch(/^tenses\./);
    for (const subject of SUBJECT_THEMES) expect(labelFor.subject(t, subject)).not.toMatch(/^subjects\./);
    for (const mode of ACTIVITY_MODES) {
      expect(labelFor.activityMode(t, mode)).not.toMatch(/^present\./);
      expect(labelFor.activityHint(t, mode)).not.toMatch(/^present\./);
    }
    expect(labelFor.pos(t, 'person')).toBe('Person');
    expect(labelFor.pos(makeT('zh-Hans'), 'verb')).toBe('动词');
  });
});
