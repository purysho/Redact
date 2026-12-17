/** Generate stage: sentence settings, local engine output, unknown words, manual sentences and approval. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { labelFor, type Translate } from '../i18n';
import { locateTarget, makeCard, relinkCard } from '../core/cards';
import { generateLocal, type GeneratedSentence, type UnknownTerm } from '../core/generate';
import { newSeed } from '../core/ids';
import { cardsFromGenerated, nowIso, updateSettings } from '../core/lesson';
import { LEARNER_LEVELS, SUBJECT_THEMES, TENSE_KEYS, type Card, type HintLanguage, type LearnerLevel, type Lesson, type LessonSettings, type PartOfSpeech, type SubjectTheme, type TenseKey } from '../core/types';
import { IconCheck, IconPlus, IconRefresh, IconTrash } from './icons';

const POS_OPTIONS: PartOfSpeech[] = ['person', 'thing', 'animal', 'place', 'food', 'verb', 'adjective', 'abstract', 'event', 'phrase'];
const HINTS: HintLanguage[] = ['none', 'en', 'zh-Hans'];

export interface GenerateProps {
  t: Translate;
  lesson: Lesson;
  onChange: (lesson: Lesson) => void;
  onPresent: () => void;
}

interface GenOutcome {
  unknown: UnknownTerm[];
  added: number;
}

export function Generate({ t, lesson, onChange, onPresent }: GenerateProps) {
  const { settings, terms } = lesson;
  const [unknown, setUnknown] = useState<UnknownTerm[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualTerm, setManualTerm] = useState('');
  const [manualText, setManualText] = useState('');
  const [manualError, setManualError] = useState<string | null>(null);
  const seedRef = useRef<number>(newSeed());
  const [targetDrafts, setTargetDrafts] = useState<Record<string, string>>({});

  const included = useMemo(() => terms.filter((term) => term.included && term.display.trim().length > 0), [terms]);
  const cards = lesson.cards;
  const approvedCount = cards.filter((card) => card.approved).length;

  const setSettings = (patch: Partial<LessonSettings>) => onChange(updateSettings(lesson, patch));

  const runLocal = (onlyTermIds: string[] | null, seed: number): GenOutcome => {
    const pool = included.filter((term) => !onlyTermIds || onlyTermIds.includes(term.id));
    const result = generateLocal(
      pool.map((term) => ({ id: term.id, display: term.display, meaning: term.meaning, partOfSpeech: term.partOfSpeech, language: term.language })),
      { ...lesson.settings, generator: 'local' },
      seed,
    );
    const existingIds = new Set(lesson.cards.map((card) => card.id));
    let fresh = cardsFromGenerated(result.sentences, lesson.terms, 'template').filter((card) => !existingIds.has(card.id));
    if (onlyTermIds) {
      // Replace instead of duplicating for regenerated words; keep approval for the target that was already checked.
      const replaced = new Set(onlyTermIds);
      fresh = fresh.map((card) => {
        const old = lesson.cards.find((c) => c.termId === card.termId && replaced.has(c.termId ?? ''));
        return old && old.approved ? { ...card, approved: true } : card;
      });
      onChange({ ...lesson, cards: [...lesson.cards.filter((c) => !(c.termId && replaced.has(c.termId))), ...fresh], updatedAt: nowIso() });
    } else {
      onChange({ ...lesson, cards: [...lesson.cards, ...fresh], updatedAt: nowIso() });
    }
    setUnknown(result.unknown);
    return { unknown: result.unknown, added: fresh.length };
  };

  const generate = () => {
    if (included.length === 0 || busy) return;
    setBusy(true);
    setNotice(null);
    // Let the button paint its busy state before the synchronous engine runs.
    window.setTimeout(() => {
      try {
        seedRef.current = newSeed();
        const outcome = runLocal(null, seedRef.current);
        const limit = Math.max(0, settings.sentenceCount - lesson.cards.length);
        void limit;
        if (outcome.added === 0) setNotice(t('generate.unknownHelp'));
      } catch {
        setNotice(t('errors.generic', { reason: 'generation-failed' }));
      } finally {
        setBusy(false);
      }
    }, 20);
  };

  // Remove cards beyond the requested count (only unapproved template cards) is deliberately left to the teacher.
  const regenerateOne = (card: Card) => {
    const termId = card.termId;
    if (!termId) return;
    setBusy(true);
    window.setTimeout(() => {
      try {
        runLocal([termId], newSeed());
      } finally {
        setBusy(false);
      }
    }, 15);
  };

  const patchCard = (id: string, patch: Partial<Card>) => {
    onChange({ ...lesson, cards: lesson.cards.map((card) => (card.id === id ? { ...card, ...patch } : card)), updatedAt: nowIso() });
  };

  const editText = (card: Card, text: string) => {
    const termsForCard = card.termId ? lesson.terms.filter((term) => term.id === card.termId) : [];
    const candidates = [...termsForCard.map((term) => term.display), ...card.targetSpans.map((span) => span.surface)];
    const found = locateTarget(text, candidates);
    const spans = found
      ? [{ start: found.start, end: found.end, termId: card.termId, hint: card.hint, translation: card.translation }]
      : [];
    const rebuilt = makeCard(text, spans, { termId: card.termId, hint: card.hint, translation: card.translation, provenance: card.provenance === 'original' ? 'original' : 'manual', needsReview: card.needsReview });
    patchCard(card.id, { text, targetSpans: rebuilt.targetSpans, edited: true, approved: false });
    setTargetDrafts((drafts) => ({ ...drafts, [card.id]: found ? '' : drafts[card.id] ?? '' }));
  };

  /** Teacher points out the target phrase when a manual sentence does not contain the word verbatim. */
  const applyTargetDraft = (card: Card, surface: string) => {
    const trimmed = surface.trim();
    if (!trimmed) {
      setTargetDrafts((drafts) => ({ ...drafts, [card.id]: '' }));
      return;
    }
    const found = locateTarget(card.text, [trimmed]);
    if (!found) {
      setManualError(t('generate.targetRequired'));
      return;
    }
    setManualError(null);
    const rebuilt = makeCard(card.text, [{ start: found.start, end: found.end, termId: card.termId, hint: card.hint, translation: card.translation }], { termId: card.termId, hint: card.hint, translation: card.translation, provenance: 'manual' });
    patchCard(card.id, { targetSpans: rebuilt.targetSpans, edited: true, approved: false });
  };

  const approve = (card: Card, approved: boolean) => patchCard(card.id, { approved });

  const approveAll = () => {
    onChange({
      ...lesson,
      cards: lesson.cards.map((card) => (card.targetSpans.length > 0 ? { ...card, approved: true } : card)),
      updatedAt: nowIso(),
    });
  };

  const removeCard = (id: string) => onChange({ ...lesson, cards: lesson.cards.filter((card) => card.id !== id), updatedAt: nowIso() });

  const tagUnknown = (termId: string, pos: PartOfSpeech) => {
    const nextTerms = lesson.terms.map((term) => (term.id === termId ? { ...term, partOfSpeech: pos } : term));
    onChange({ ...lesson, terms: nextTerms, updatedAt: nowIso() });
    setNotice(t('generate.tagAdded'));
    setUnknown((list) => list.filter((item) => item.termId !== termId));
  };

  const addManual = () => {
    const text = manualText.trim();
    const term = included.find((x) => x.id === manualTerm) ?? included[0];
    if (!text) return;
    if (!term) {
      setManualError(t('generate.targetRequired'));
      return;
    }
    const found = locateTarget(text, [term.display]);
    if (!found) {
      setManualError(t('generate.targetRequired'));
      return;
    }
    const card = makeCard(text, [{ start: found.start, end: found.end, termId: term.id, hint: term.meaning, translation: term.meaning }], { termId: term.id, hint: term.meaning, translation: term.meaning, provenance: 'manual' });
    card.approved = true;
    setManualError(null);
    setManualText('');
    onChange({ ...lesson, cards: [...lesson.cards, card], updatedAt: nowIso() });
  };

  // Keep spans anchored when terms were renamed in Review.
  useEffect(() => {
    const needsRelink = lesson.cards.some((card) => card.provenance !== 'original' && card.targetSpans.length === 0 && card.termId);
    if (!needsRelink) return;
    const relinked = lesson.cards.map((card) => (card.targetSpans.length === 0 && card.termId ? relinkCard(card, lesson.terms) : card));
    onChange({ ...lesson, cards: relinked });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div>
      <div className="gen-grid">
        <aside className="panel settings-panel" aria-label={t('generate.settings')}>
          <h2>{t('generate.settings')}</h2>
          <label className="field">
            <span>{t('generate.level')}</span>
            <select className="select" value={settings.level} onChange={(e) => setSettings({ level: e.target.value as LearnerLevel })}>
              {LEARNER_LEVELS.map((level) => (
                <option key={level} value={level}>
                  {labelFor.level(t, level)}
                </option>
              ))}
            </select>
          </label>
          <div className="gen-pair">
            <label className="field">
              <span>{t('generate.tense')}</span>
              <select className="select" value={settings.tense} onChange={(e) => setSettings({ tense: e.target.value as TenseKey })}>
                {TENSE_KEYS.map((tense) => (
                  <option key={tense} value={tense}>
                    {labelFor.tense(t, tense)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t('generate.count')}</span>
              <input
                className="input"
                type="number"
                min={1}
                max={40}
                value={settings.sentenceCount}
                onChange={(e) => {
                  const n = Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1)));
                  setSettings({ sentenceCount: n });
                }}
              />
            </label>
          </div>
          <label className="field">
            <span>{t('generate.subject')}</span>
            <select className="select" value={settings.subject} onChange={(e) => setSettings({ subject: e.target.value as SubjectTheme })}>
              {SUBJECT_THEMES.map((subject) => (
                <option key={subject} value={subject}>
                  {labelFor.subject(t, subject)}
                </option>
              ))}
            </select>
          </label>
          <div className="gen-pair">
            <label className="field">
              <span>{t('generate.hintLanguage')}</span>
              <select className="select" value={settings.hintLanguage} onChange={(e) => setSettings({ hintLanguage: e.target.value as HintLanguage })}>
                {HINTS.map((hint) => (
                  <option key={hint} value={hint}>
                    {labelFor.hintLanguage(t, hint)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t('generate.spelling')}</span>
              <select className="select" value={settings.spelling} onChange={(e) => setSettings({ spelling: e.target.value as LessonSettings['spelling'] })}>
                <option value="en-GB">{t('spelling.enGB')}</option>
                <option value="en-US">{t('spelling.enUS')}</option>
              </select>
            </label>
          </div>
          <label className="field">
            <span>{t('generate.engine')}</span>
            <select
              className="select"
              value={settings.generator}
              onChange={(e) => {
                const generator = e.target.value as LessonSettings['generator'];
                setSettings({ generator });
                if (generator === 'ai') setNotice(t('generate.aiUnavailable'));
              }}
            >
              <option value="local">{t('generate.engineLocal')}</option>
              <option value="ai">{t('generate.engineAi')}</option>
            </select>
          </label>
          <button type="button" className="btn btn-primary" onClick={generate} disabled={busy || included.length === 0}>
            <IconRefresh size={18} /> {busy ? t('toast.generating') : cards.length > 0 ? t('generate.regenerate') : t('generate.go')}
          </button>
          <p className="faint">{t('generate.howItWorks')}</p>
        </aside>

        <section className="stack" aria-label={t('generate.title')}>
          {notice ? (
            <div className="notice notice-info" role="status">
              {notice}
            </div>
          ) : null}

          {unknown.length > 0 ? (
            <div className="panel unknown-panel">
              <div className="panel-head">
                <h2 style={{ fontSize: '1.02rem' }}>{t('generate.unknownTitle', { count: unknown.length })}</h2>
              </div>
              <p className="faint">{t('generate.unknownHelp')}</p>
              <div className="unknown-list">
                {unknown.map((item) => (
                  <div className="unknown-row" key={item.termId}>
                    <div className="unknown-word">
                      <b>{item.display}</b>
                      <span className="faint">
                        {item.reason === 'not-english' ? t('generate.unknownNotEnglish') : item.reason === 'generation-failed' ? t('generate.unknownFailed') : t('generate.unknownNeedsPos')}
                      </span>
                    </div>
                    <select
                      className="select input-sm"
                      value=""
                      aria-label={`${t('review.tag')}: ${item.display}`}
                      onChange={(e) => {
                        if (e.target.value) tagUnknown(item.termId, e.target.value as PartOfSpeech);
                      }}
                    >
                      <option value="">{t('generate.untagged')}</option>
                      {POS_OPTIONS.filter(() => item.reason !== 'not-english').map((pos) => (
                        <option key={pos} value={pos}>
                          {labelFor.pos(t, pos)}
                        </option>
                      ))}
                    </select>
                    <span />
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {cards.length === 0 ? (
            <div className="gen-empty">
              <p>{t('generate.noCards')}</p>
              {included.length === 0 ? <p className="faint">{t('review.pasteFirst')}</p> : null}
            </div>
          ) : (
            <div className="gen-cards">
              {cards.map((card, index) => {
                const term = lesson.terms.find((x) => x.id === card.termId);
                const hasTarget = card.targetSpans.length > 0;
                return (
                  <article key={card.id} className={card.approved ? 'gen-card approved' : 'gen-card unapproved'}>
                    <div className="gen-card-top">
                      <span className="gen-num">{index + 1}</span>
                      <span className="chip">{labelFor.provenance(t, card.provenance)}</span>
                      {card.needsReview ? <span className="chip chip-warn">{t('generate.needsReview')}</span> : null}
                      {!hasTarget ? <span className="chip chip-err">{t('generate.noTarget')}</span> : null}
                      <span className="spacer" />
                      {card.provenance !== 'original' && card.termId ? (
                        <button type="button" className="btn btn-sm btn-ghost" onClick={() => regenerateOne(card)} disabled={busy} title={t('generate.regenerateOne')}>
                          <IconRefresh size={15} /> {t('generate.regenerateOne')}
                        </button>
                      ) : null}
                      <button type="button" className="icon-btn" onClick={() => removeCard(card.id)} aria-label={`${t('common.remove')} ${index + 1}`} title={t('common.remove')}>
                        <IconTrash size={17} />
                      </button>
                    </div>

                    <textarea
                      className="gen-sentence"
                      value={card.text}
                      rows={Math.max(1, Math.ceil(card.text.length / 64))}
                      lang="en"
                      spellCheck
                      aria-label={`${t('generate.sentenceText')} ${index + 1}`}
                      onChange={(e) => editText(card, e.target.value)}
                    />

                    {!hasTarget ? (
                      <div className="row">
                        <label className="field" style={{ flex: '1 1 200px' }}>
                          <span>{t('generate.target')}</span>
                          <input
                            className="input input-sm"
                            value={targetDrafts[card.id] ?? ''}
                            placeholder={card.targetSpans[0]?.surface ?? term?.display ?? ''}
                            onChange={(e) => setTargetDrafts((drafts) => ({ ...drafts, [card.id]: e.target.value }))}
                            onBlur={(e) => {
                              if (e.target.value.trim()) applyTargetDraft(card, e.target.value);
                            }}
                          />
                        </label>
                        {manualError ? <span className="chip chip-err">{manualError}</span> : null}
                      </div>
                    ) : null}

                    <div className="gen-card-foot">
                      <span className="gen-target">
                        {t('generate.target')}: <b>{card.targetSpans.map((span) => span.surface).join(', ') || '—'}</b>
                        {term?.meaning ? <span className="faint"> · {term.meaning}</span> : null}
                      </span>
                      <span className="spacer" />
                      <button
                        type="button"
                        className={card.approved ? 'btn btn-sm btn-ink' : 'btn btn-sm'}
                        onClick={() => approve(card, !card.approved)}
                        disabled={!hasTarget}
                        aria-pressed={card.approved}
                        title={t('generate.sentenceApproved')}
                      >
                        <IconCheck size={15} /> {card.approved ? t('generate.approved') : t('generate.approve')}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {cards.length > 1 ? (
            <div className="row">
              <button type="button" className="btn btn-sm" onClick={approveAll}>
                <IconCheck size={15} /> {t('generate.approveAll')}
              </button>
              <span className="faint">
                {approvedCount} / {cards.length}
              </span>
            </div>
          ) : null}

          {included.length > 0 ? (
            <div className="manual-form">
              <b>{t('generate.addManualTitle')}</b>
              <label className="field">
                <span>{t('generate.chooseTarget')}</span>
                <select className="select input-sm" value={manualTerm || included[0]?.id || ''} onChange={(e) => setManualTerm(e.target.value)}>
                  {included.map((term) => (
                    <option key={term.id} value={term.id}>
                      {term.display}
                      {term.meaning ? ` — ${term.meaning}` : ''}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>{t('generate.sentenceText')}</span>
                <input
                  className="input"
                  value={manualText}
                  lang="en"
                  placeholder={t('generate.sentencePlaceholder')}
                  onChange={(e) => {
                    setManualText(e.target.value);
                    setManualError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') addManual();
                  }}
                />
              </label>
              {manualError ? <div className="notice notice-err">{manualError}</div> : null}
              <div>
                <button type="button" className="btn btn-sm" onClick={addManual} disabled={!manualText.trim()}>
                  <IconPlus size={15} /> {t('generate.saveCard')}
                </button>
              </div>
            </div>
          ) : null}

          <p className="faint">{t('levels.help')}</p>
        </section>
      </div>

      <div className="gen-foot">
        <span className="muted">{t('generate.presentCount', { count: cards.filter((c) => c.approved && c.targetSpans.length > 0).length })}</span>
        <span className="spacer" />
        <button type="button" className="btn btn-primary btn-lg" onClick={onPresent}>
          {t('generate.present')} <span aria-hidden="true">→</span>
        </button>
      </div>
    </div>
  );
}

/** Exposed for tests: a generated sentence list is only ever converted through cardsFromGenerated. */
export type { GeneratedSentence };
