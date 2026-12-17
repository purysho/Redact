/** Review stage: editable vocabulary bank, mode switch between vocabulary and existing text. */
import { useMemo, useState } from 'react';
import { labelFor, type Translate } from '../i18n';
import type { BankLine } from '../core/bankTypes';
import { relinkCard } from '../core/cards';
import { newId } from '../core/ids';
import { cardsFromPassage, nowIso } from '../core/lesson';
import { LOW_CONFIDENCE, normaliseKey } from '../core/normalise';
import type { Card, Lesson, LessonMode, PartOfSpeech, Term } from '../core/types';
import { IconPlus, IconTrash, IconArrowLeft } from './icons';

const POS_OPTIONS: PartOfSpeech[] = ['person', 'thing', 'animal', 'place', 'food', 'verb', 'adjective', 'abstract', 'event', 'phrase'];

/** Lines that read as running text, falling back to every source line when none were detected. */
export function passageLinesFor(lesson: Lesson): BankLine[] {
  const seen = new Set<string>();
  const pick = (onlyPassage: boolean): BankLine[] => {
    const out: BankLine[] = [];
    for (const line of lesson.sourceLines) {
      if (onlyPassage && !line.forcePassage) continue;
      const text = line.text.replace(/\s+/g, ' ').trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      out.push({ sourceId: line.sourceId, filename: line.filename, page: line.page, row: line.row, text, confidence: line.confidence });
      if (out.length >= 400) break;
    }
    return out;
  };
  const detected = pick(true);
  return detected.length > 0 ? detected : pick(false);
}

/** Switch between vocabulary and existing-text modes without losing the teacher's source text. */
export function applyMode(lesson: Lesson, mode: LessonMode): Lesson {
  if (lesson.mode === mode) return lesson;
  const base: Lesson = { ...lesson, mode, stage: 'review', updatedAt: nowIso() };
  if (mode === 'passage') {
    const lines = passageLinesFor(lesson);
    const cards = cardsFromPassage(lines, lesson.terms);
    return cards.length > 0 ? { ...base, cards } : base;
  }
  // Back to vocabulary: original passage cards are dropped; generated/manual sentences are kept.
  return { ...base, cards: lesson.cards.filter((c) => c.provenance !== 'original') };
}

/** Re-anchor target spans after the term list changed. Passage cards keep their wording and are rebuilt on continue. */
export function relinkLesson(lesson: Lesson, terms: Term[]): Lesson {
  const cards: Card[] = lesson.mode === 'passage' ? lesson.cards : lesson.cards.map((card) => relinkCard(card, terms));
  return { ...lesson, terms, cards, updatedAt: nowIso() };
}

export interface ReviewProps {
  t: Translate;
  lesson: Lesson;
  onChange: (lesson: Lesson) => void;
  onContinue: () => void;
  storageBusy?: boolean;
}

export function Review({ t, lesson, onChange, onContinue, storageBusy }: ReviewProps) {
  const [focusId, setFocusId] = useState<string | null>(null);
  const terms = lesson.terms;
  const includedCount = useMemo(() => terms.filter((term) => term.included && term.display.trim().length > 0).length, [terms]);
  const passageLines = useMemo(() => passageLinesFor(lesson), [lesson]);
  const isPassage = lesson.mode === 'passage';
  const canContinue = isPassage ? lesson.cards.length > 0 || includedCount > 0 : includedCount > 0;

  const patchTerm = (id: string, patch: Partial<Term>) => {
    const nextTerms = terms.map((term) => {
      if (term.id !== id) return term;
      const merged = { ...term, ...patch };
      if (patch.display !== undefined) merged.lemma = normaliseKey(patch.display);
      return merged;
    });
    onChange(relinkLesson(lesson, nextTerms));
  };

  const removeTerm = (id: string) => {
    onChange(relinkLesson(lesson, terms.filter((term) => term.id !== id)));
  };

  const addTerm = () => {
    const term: Term = { id: newId('term'), lemma: '', display: '', language: 'en', included: true };
    setFocusId(term.id);
    onChange(relinkLesson(lesson, [...terms, term]));
  };

  const setAllIncluded = (included: boolean) => {
    onChange(relinkLesson(lesson, terms.map((term) => ({ ...term, included }))));
  };

  const changeMode = (mode: LessonMode) => {
    if (mode === lesson.mode) return;
    onChange(applyMode(lesson, mode));
  };

  return (
    <div className="stack">
      <div className="mode-switch" role="group" aria-label={t('review.title')}>
        <button type="button" className="mode-option" aria-pressed={!isPassage} onClick={() => changeMode('vocabulary')}>
          <span className="mode-name">
            {t('review.modeVocabulary')}
            {!isPassage && terms.length > 0 ? <span className="chip chip-lime">{t('review.suggested')}</span> : null}
          </span>
          <span className="mode-hint">{t('review.modeHintVocabulary')}</span>
        </button>
        <button type="button" className="mode-option" aria-pressed={isPassage} onClick={() => changeMode('passage')}>
          <span className="mode-name">
            {t('review.modePassage')}
            {isPassage ? <span className="chip chip-lime">{t('review.suggested')}</span> : null}
          </span>
          <span className="mode-hint">{t('review.modeHintPassage')}</span>
        </button>
      </div>

      <div className="review-grid">
        <section className="panel" aria-label={t('review.bank')}>
          <div className="panel-head">
            <h2>{t('review.bank')}</h2>
            <span className="chip">{t('start.terms', { count: terms.length })}</span>
            <span className="chip">{t('start.cards', { count: lesson.cards.length })}</span>
          </div>

          {terms.length === 0 ? (
            <div className="bank-empty">{t('review.pasteFirst')}</div>
          ) : (
            <div className="bank-table" role="table" aria-label={t('review.bank')}>
              <div className="bank-row bank-row-head" role="row" aria-hidden="true">
                <span />
                <span>{t('review.term')}</span>
                <span>{t('review.meaning')}</span>
                <span>{t('review.tag')}</span>
                <span />
              </div>
              {terms.map((term, index) => {
                const lowConfidence = term.confidence !== undefined && term.confidence < LOW_CONFIDENCE;
                return (
                  <div key={term.id} className={term.included ? 'bank-row' : 'bank-row excluded'} role="row">
                    <label className="check-cell" title={t('review.includedHint')}>
                      <input
                        type="checkbox"
                        checked={term.included}
                        onChange={(e) => patchTerm(term.id, { included: e.target.checked })}
                        aria-label={`${t('review.included')}: ${term.display || t('review.termFor', { index: index + 1 })}`}
                      />
                    </label>
                    <div className="term-cell bank-term-wrap">
                      <input
                        className="input input-sm"
                        value={term.display}
                        autoFocus={term.id === focusId}
                        placeholder={t('review.termPlaceholder')}
                        aria-label={t('review.termFor', { index: index + 1 })}
                        onChange={(e) => patchTerm(term.id, { display: e.target.value })}
                        onBlur={() => {
                          if (focusId === term.id) setFocusId(null);
                        }}
                        autoComplete="off"
                        autoCapitalize="off"
                        spellCheck={false}
                      />
                      {lowConfidence || term.partOfSpeech === undefined ? (
                        <div className="bank-flags">
                          {lowConfidence ? (
                            <span className="chip chip-warn">
                              {t('review.lowConfidence')} · {term.confidence}%
                            </span>
                          ) : null}
                          {term.partOfSpeech === undefined ? <span className="chip chip-outline pos-tag">{t('review.unknownPos')}</span> : null}
                        </div>
                      ) : null}
                    </div>
                    <div className="meaning-cell">
                      <input
                        className="input input-sm"
                        value={term.meaning ?? ''}
                        placeholder={t('review.addMeaning')}
                        aria-label={t('review.meaningFor', { term: term.display || t('review.termFor', { index: index + 1 }) })}
                        onChange={(e) => patchTerm(term.id, { meaning: e.target.value })}
                        autoComplete="off"
                        spellCheck={false}
                      />
                    </div>
                    <div className="pos-cell">
                      <select
                        className={term.partOfSpeech === undefined ? 'select input-sm pos-tag' : 'select input-sm'}
                        value={term.partOfSpeech ?? ''}
                        aria-label={`${t('review.tag')}: ${term.display || index + 1}`}
                        title={t('review.tagHint')}
                        onChange={(e) => patchTerm(term.id, { partOfSpeech: (e.target.value || undefined) as PartOfSpeech | undefined })}
                      >
                        <option value="">{t('review.unknownPos')}</option>
                        {POS_OPTIONS.map((pos) => (
                          <option key={pos} value={pos}>
                            {labelFor.pos(t, pos)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="remove-cell">
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => removeTerm(term.id)}
                        aria-label={t('review.removeTerm', { term: term.display || t('review.termFor', { index: index + 1 }) })}
                        title={t('common.remove')}
                      >
                        <IconTrash size={18} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <div className="bank-foot">
            <button type="button" className="btn btn-sm" onClick={addTerm}>
              <IconPlus size={16} /> {t('review.addTerm')}
            </button>
            <span className="spacer" />
            <button type="button" className="link-btn" onClick={() => setAllIncluded(true)} disabled={terms.length === 0}>
              {t('review.selectAll')}
            </button>
            <button type="button" className="link-btn" onClick={() => setAllIncluded(false)} disabled={terms.length === 0}>
              {t('review.selectNone')}
            </button>
          </div>
          <p className="faint">{t('review.includedHint')}</p>
        </section>

        <aside className="side-panel">
          <div className="panel">
            <div className="row">
              <span className="chip chip-ink">{t('start.terms', { count: includedCount })}</span>
              <span className="chip">{t('start.cards', { count: lesson.cards.length })}</span>
            </div>
            {isPassage ? (
              passageLines.length > 0 ? (
                <p className="faint">{t('review.passageLines', { count: passageLines.length })}</p>
              ) : (
                <p className="faint">{t('review.noSources')}</p>
              )
            ) : (
              <p className="faint">{t('review.modeHintVocabulary')}</p>
            )}
            <button type="button" className="btn btn-primary btn-lg" onClick={onContinue} disabled={!canContinue}>
              {isPassage ? (
                <>
                  {t('review.continuePassage')} <span aria-hidden="true">→</span>
                </>
              ) : (
                <>
                  {t('review.continue')} <span aria-hidden="true">→</span>
                </>
              )}
            </button>
            {storageBusy ? <span className="faint">{t('common.saving')}</span> : null}
          </div>

          {isPassage && passageLines.length > 0 ? (
            <div className="panel">
              <div className="panel-head">
                <h2 style={{ fontSize: '1rem' }}>{t('review.textMode')}</h2>
              </div>
              <p className="faint">{t('review.textModeHelp')}</p>
              <div className="passage-lines">
                {passageLines.slice(0, 40).map((line, i) => (
                  <div className="passage-line" key={`${line.row ?? i}-${i}`}>
                    {line.text}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      <div className="row" style={{ marginTop: '0.25rem' }}>
        <span className="faint row" style={{ gap: '0.35rem' }}>
          <IconArrowLeft size={14} /> {t('paste.help')}
        </span>
      </div>
    </div>
  );
}
