/** Presentation stage: four activities over approved sentences in a dark, projected layout with keyboard control. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { labelFor, type Translate } from '../i18n';
import { renderRuns, type Mask } from '../core/mask';
import {
  chunkInfoFor,
  difficultyInfo,
  hiddenMasks,
  masksForCard,
  nextRevealTarget,
  revealAllIds,
  toggleId,
} from '../core/session';
import { ACTIVITY_MODES, type ActivityMode, type Card, type Lesson, type Session } from '../core/types';
import {
  IconArrowDown,
  IconArrowUp,
  IconChevronLeft,
  IconChevronRight,
  IconExpand,
  IconEye,
  IconHint,
  IconLayers,
  IconPlay,
  IconRefresh,
  IconTimer,
  IconX,
} from './icons';

export interface PresentProps {
  t: Translate;
  lesson: Lesson;
  session: Session;
  onSession: (session: Session) => void;
  onExit: () => void;
  /** Persist function for the session; called whenever it changes while presenting. */
  notify?: (message: string) => void;
}

function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
}

export function Present({ t, lesson, session, onSession, onExit }: PresentProps) {
  const cards = useMemo(() => {
    const approved = lesson.cards.filter((c) => c.approved);
    return approved.length > 0 ? approved : lesson.cards;
  }, [lesson.cards]);
  const terms = lesson.terms;
  const mode = session.mode;
  const info = difficultyInfo(mode);
  const [started, setStarted] = useState(false);
  const [showOrder, setShowOrder] = useState(false);
  const [, setIsFull] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const [remaining, setRemaining] = useState(session.timerSeconds);
  /** Teacher's explicit choice for the hint on the current card; `null` follows the activity default. */
  const [hintOpen, setHintOpen] = useState<boolean | null>(null);
  const flashTimer = useRef<number | null>(null);

  const index = Math.max(0, Math.min(cards.length - 1, session.cardIndex));
  const card: Card | undefined = cards[index];
  const cardId = card?.id ?? '';
  const hintText = card?.translation ?? card?.hint;
  const hintsAllowed = lesson.settings.hintLanguage !== 'none' && Boolean(hintText);
  // Vocabulary cloze starts with the meaning visible; every other activity hides it until asked for.
  const hintVisible = hintsAllowed && (hintOpen ?? (mode === 'vocab-cloze' && session.level === 0));
  const toggleHint = useCallback(() => {
    if (!hintsAllowed) return;
    setHintOpen(!hintVisible);
  }, [hintVisible, hintsAllowed]);

  useEffect(() => {
    setHintOpen(null);
  }, [cardId, mode, session.level]);

  const redactedIds = session.redactedIdsByCard?.[cardId] ?? [];
  const revealedIds = session.revealedIdsByCard[cardId] ?? [];

  const masks = useMemo(
    () => (card ? masksForCard(card, terms, mode, session.level, session.seed, index, redactedIds) : { all: [], active: [], baseRedacted: false }),
    [card, terms, mode, session.level, session.seed, index, redactedIds],
  );
  const hidden = useMemo(() => hiddenMasks(masks.active, revealedIds), [masks.active, revealedIds]);
  const chunks = useMemo(() => (card && mode === 'reconstruction' ? chunkInfoFor(card, session.seed, index) : null), [card, mode, session.seed, index]);

  const showFlash = useCallback((message: string) => {
    setFlash(message);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(null), 1800);
  }, []);

  useEffect(() => () => { if (flashTimer.current) window.clearTimeout(flashTimer.current); }, []);

  // Fullscreen state sync.
  useEffect(() => {
    const onChange = () => setIsFull(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, []);

  const update = useCallback(
    (patch: Partial<Session>) => {
      onSession({ ...session, ...patch, updatedAt: new Date().toISOString() });
    },
    [onSession, session],
  );

  const setCardRevealed = useCallback(
    (next: string[]) => {
      update({ revealedIdsByCard: { ...session.revealedIdsByCard, [cardId]: next } });
    },
    [cardId, session.revealedIdsByCard, update],
  );

  const setCardRedacted = useCallback(
    (next: string[]) => {
      update({ redactedIdsByCard: { ...(session.redactedIdsByCard ?? {}), [cardId]: next } });
    },
    [cardId, session.redactedIdsByCard, update],
  );

  // ── actions ────────────────────────────────────────────────────────────────
  const revealNext = useCallback(() => {
    if (!card) return;
    const next = nextRevealTarget(mode, masks.active, revealedIds, card, session.seed, index);
    if (next && !revealedIds.includes(next)) setCardRevealed([...revealedIds, next]);
  }, [card, index, masks.active, mode, revealedIds, session.seed, setCardRevealed]);

  const revealAll = useCallback(() => {
    if (!card) return;
    const ids = mode === 'reconstruction' ? (chunks?.chunks.map((c) => `c${c.index}`) ?? []) : masks.active.map((m) => m.id);
    setCardRevealed(revealAllIds(revealedIds, ids));
  }, [card, chunks, masks.active, mode, revealedIds, setCardRevealed]);

  const rehide = useCallback(() => {
    if (!card) return;
    update({
      revealedIdsByCard: { ...session.revealedIdsByCard, [cardId]: [] },
      redactedIdsByCard: { ...(session.redactedIdsByCard ?? {}), [cardId]: [] },
    });
  }, [card, cardId, session.redactedIdsByCard, session.revealedIdsByCard, update]);

  const goCard = useCallback(
    (delta: number) => {
      if (cards.length === 0) return;
      const nextIndex = Math.max(0, Math.min(cards.length - 1, index + delta));
      if (nextIndex !== index) update({ cardIndex: nextIndex });
    },
    [cards.length, index, update],
  );

  const changeDifficulty = useCallback(
    (delta: number) => {
      if (info.max === info.min) return;
      const level = Math.max(info.min, Math.min(info.max, session.level + delta));
      if (level !== session.level) update({ level });
    },
    [info.max, info.min, session.level, update],
  );

  const chooseMode = (nextMode: ActivityMode) => {
    const nextInfo = difficultyInfo(nextMode);
    update({
      mode: nextMode,
      level: nextMode === mode ? Math.max(nextInfo.min, Math.min(nextInfo.max, session.level)) : nextInfo.initial,
    });
    setShowOrder(false);
  };

  const toggleFullscreen = useCallback(async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen();
      else showFlash(t('present.fullscreenDenied'));
    } catch {
      showFlash(t('present.fullscreenDenied'));
    }
  }, [showFlash, t]);

  const startPresenting = () => {
    if (cards.length === 0) return;
    if (!session.startedAt) update({ startedAt: new Date().toISOString() });
    setStarted(true);
  };

  // Timer countdown.
  useEffect(() => {
    if (!started || !session.timerEnabled) return;
    if (remaining <= 0) {
      showFlash(t('present.timeUp'));
      return;
    }
    const id = window.setTimeout(() => setRemaining((r) => r - 1), 1000);
    return () => window.clearTimeout(id);
  }, [remaining, session.timerEnabled, showFlash, started, t]);

  // Keyboard control (blueprint shortcut set).
  useEffect(() => {
    if (!started) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (isTypingTarget(e.target)) return;
      switch (e.key) {
        case ' ':
          e.preventDefault();
          revealNext();
          break;
        case 'ArrowRight':
          e.preventDefault();
          goCard(1);
          break;
        case 'ArrowLeft':
          e.preventDefault();
          goCard(-1);
          break;
        case 'ArrowUp':
          e.preventDefault();
          changeDifficulty(1);
          break;
        case 'ArrowDown':
          e.preventDefault();
          changeDifficulty(-1);
          break;
        case 'r':
        case 'R':
          revealAll();
          break;
        case 'h':
        case 'H':
          rehide();
          break;
        case 't':
        case 'T':
          toggleHint();
          break;
        case 'f':
        case 'F':
          void toggleFullscreen();
          break;
        case 'Escape':
          if (!document.fullscreenElement) onExit();
          break;
        default:
          break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [changeDifficulty, goCard, onExit, rehide, revealAll, revealNext, started, toggleFullscreen, toggleHint]);

  // ── rendering helpers ──────────────────────────────────────────────────────
  const total = mode === 'reconstruction' ? chunks?.chunks.length ?? 0 : masks.all.length;
  const hiddenCount = mode === 'reconstruction' ? total - revealedIds.filter((id) => id.startsWith('c')).length : hidden.length;
  const percent = total > 0 ? Math.round((Math.max(0, hiddenCount) / total) * 100) : 0;

  const renderMaskButton = (mask: Mask, text: string, key: string) => {
    const isShown = revealedIds.includes(mask.id);
    if (isShown) {
      return (
        <button
          key={key}
          type="button"
          className="p-answer"
          onClick={() => setCardRevealed(revealedIds.filter((id) => id !== mask.id))}
          aria-label={`${t('present.answerRevealed')}: ${text}`}
        >
          {text}
        </button>
      );
    }
    const length = Array.from(text).length;
    return (
      <button
        key={key}
        type="button"
        className="p-bar"
        style={{ ['--ch' as string]: String(Math.max(2, Math.min(14, length))) }}
        onClick={() => setCardRevealed([...revealedIds, mask.id])}
        aria-label={t('present.answerHidden')}
      >
        <span className="sr-only">{t('present.revealNext')}</span>
      </button>
    );
  };

  const renderPassage = (text: string) => {
    const redacted = new Set(redactedIds);
    const revealed = new Set(revealedIds);
    return masks.all.map((mask, i) => {
      const word = text.slice(mask.start, mask.end);
      const isRedacted = redacted.has(mask.id);
      if (!isRedacted) {
        return (
          <button
            key={`w${i}`}
            type="button"
            className="p-word"
            onClick={() => setCardRedacted([...redactedIds, mask.id])}
            title={t('present.revealNext')}
          >
            {word}
          </button>
        );
      }
      if (revealed.has(mask.id)) {
        return (
          <button
            key={`w${i}`}
            type="button"
            className="p-answer"
            onClick={() => setCardRevealed(revealedIds.filter((id) => id !== mask.id))}
            aria-label={`${t('present.answerRevealed')}: ${word}`}
          >
            {word}
          </button>
        );
      }
      return (
        <button
          key={`w${i}`}
          type="button"
          className="p-bar"
          style={{ ['--ch' as string]: String(Math.max(2, Math.min(14, Array.from(word).length))) }}
          onClick={() => setCardRevealed([...revealedIds, mask.id])}
          aria-label={t('present.answerHidden')}
        >
          <span className="sr-only">{word}</span>
        </button>
      );
    });
  };

  const renderRunsMode = (text: string) => {
    const runs = renderRuns(text, masks.active);
    return runs.map((run, i) => (run.mask ? renderMaskButton(run.mask, run.text, `r${i}`) : <span key={`r${i}`} className="p-run">{run.text}</span>));
  };

  const renderReconstruction = () => {
    if (!chunks) return null;
    const order = showOrder ? chunks.chunks.map((c) => c.index) : chunks.shuffled;
    const shown = new Set(revealedIds);
    return (
      <div className="p-chunks">
        {order.map((chunkIndex) => {
          const chunk = chunks.chunks.find((c) => c.index === chunkIndex);
          if (!chunk) return null;
          const id = `c${chunk.index}`;
          const isShown = shown.has(id);
          return (
            <button
              key={id}
              type="button"
              className={isShown ? `p-chunk revealed${showOrder ? ' ordered' : ''}` : `p-chunk${showOrder ? ' ordered' : ''}`}
              onClick={() => setCardRevealed(toggleId(revealedIds, id))}
              aria-label={isShown ? chunk.text : t('present.answerHidden')}
            >
              {isShown ? chunk.text : <span className="slot-bar" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    );
  };

  // ── chooser / empty state ──────────────────────────────────────────────────
  const body = () => {
    if (cards.length === 0 || !card) {
      return (
        <div className="present-empty">
          <p style={{ fontSize: '1.3rem', fontWeight: 700, color: '#f8fafc' }}>{t('present.noCards')}</p>
          <p>{t('present.needCards')}</p>
          <button type="button" className="p-btn primary" onClick={onExit}>
            {t('present.exit')}
          </button>
        </div>
      );
    }

    const hintBlock = hintVisible ? (
      <div className="p-hint" lang={lesson.settings.hintLanguage === 'zh-Hans' ? 'zh-Hans' : 'en'}>
        <span>{labelFor.hintLanguage(t, lesson.settings.hintLanguage)}</span> <b>{hintText}</b>
      </div>
    ) : null;

    if (mode === 'passage') {
      return (
        <div className="p-card-wrap">
          <div className="p-sentence reading" lang={lesson.contentLanguage === 'zh-Hans' ? 'zh-Hans' : 'en'}>
            {renderPassage(card.text)}
          </div>
          {hintBlock}
        </div>
      );
    }
    if (mode === 'reconstruction') {
      return (
        <div className="p-card-wrap">
          {renderReconstruction()}
          {hintBlock}
        </div>
      );
    }
    return (
      <div className="p-card-wrap">
        <div className="p-sentence" lang="en">
          {renderRunsMode(card.text)}
        </div>
        {hintBlock}
      </div>
    );
  };

  if (!started) {
    return (
      <div className="present" role="dialog" aria-modal="true" aria-label={t('present.chooserTitle')}>
        <div className="p-chooser">
          <div className="chooser-panel">
            <div>
              <h2>{t('present.chooserTitle')}</h2>
              <p>{t('present.chooserHelp')}</p>
            </div>
            <div className="chooser-modes" role="group" aria-label={t('present.mode')}>
              {ACTIVITY_MODES.map((m) => (
                <button key={m} type="button" className="chooser-mode" aria-pressed={m === mode} onClick={() => chooseMode(m)}>
                  <b>
                    <span className="dot" aria-hidden="true" />
                    {labelFor.activityMode(t, m)}
                  </b>
                  <span>{labelFor.activityHint(t, m)}</span>
                </button>
              ))}
            </div>
            <div className="chooser-keys" aria-label={t('present.shortcuts')}>
              <div>
                <kbd>Space</kbd>
                <span>{t('present.shortcutReveal')}</span>
              </div>
              <div>
                <kbd>← →</kbd>
                <span>{t('present.shortcutCards')}</span>
              </div>
              <div>
                <kbd>↑ ↓</kbd>
                <span>{t('present.shortcutDifficulty')}</span>
              </div>
              <div>
                <kbd>R / H</kbd>
                <span>
                  {t('present.shortcutRevealAll')} · {t('present.shortcutRehide')}
                </span>
              </div>
              <div>
                <kbd>T</kbd>
                <span>{t('present.shortcutHint')}</span>
              </div>
              <div>
                <kbd>F / Esc</kbd>
                <span>
                  {t('present.shortcutFullscreen')} · {t('present.shortcutExit')}
                </span>
              </div>
            </div>
            {cards.length === 0 ? <p style={{ color: '#fca5a5' }}>{t('present.noCards')}</p> : null}
            <div className="chooser-actions">
              <button type="button" className="p-btn" onClick={onExit}>
                {t('present.exit')}
              </button>
              <button type="button" className="p-btn primary" onClick={startPresenting} disabled={cards.length === 0}>
                <IconPlay size={16} /> {t('present.start')}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const cardReady = cards.length > 0 && card;

  return (
    <div className="present" role="dialog" aria-modal="true" aria-label={t('present.mode')}>
      <header className="present-top">
        <button type="button" className="p-btn quiet" onClick={onExit}>
          <IconX size={18} /> <span className="p-label-long">{t('present.exit')}</span>
        </button>
        <div className="present-title">
          <b>{lesson.title || t('lesson.untitled')}</b>
          <span>{labelFor.activityMode(t, mode)}</span>
        </div>
        <span className="p-chip">
          <IconLayers size={14} /> {t('present.cardOf', { index: index + 1, count: cards.length })}
        </span>
        {total > 0 ? (
          <span className="p-chip">
            <IconEye size={14} /> {t('present.revealedCount', { revealed: total - Math.max(0, hiddenCount), total })}
          </span>
        ) : null}
        <button type="button" className="p-btn quiet" onClick={() => void toggleFullscreen()} title={t('present.fullscreen')}>
          <IconExpand size={18} /> <span className="p-label-long">{t('present.fullscreen')}</span>
        </button>
      </header>

      <main className="p-stage">
        {body()}
        {mode === 'passage' && cardReady ? <p className="sr-only">{t('present.passageHelp')}</p> : null}
        {flash ? (
          <div className="p-toast" role="status" aria-live="polite">
            {flash}
          </div>
        ) : null}
      </main>

      <footer className="present-bottom">
        <button type="button" className="p-btn primary" onClick={revealNext} disabled={hiddenCount <= 0} title={t('present.revealNext')}>
          <IconEye size={18} /> <span className="p-label-long">{t('present.revealNext')}</span> <span className="p-kbd">Space</span>
        </button>
        <button type="button" className="p-btn" onClick={revealAll} disabled={hiddenCount <= 0} title={t('present.revealAll')}>
          {t('present.revealAll')}
        </button>
        <button type="button" className="p-btn" onClick={rehide} title={t('present.rehide')}>
          <IconRefresh size={17} /> <span className="p-label-long">{t('present.rehide')}</span>
        </button>
        <span style={{ width: 1, height: 26, background: '#263042', marginInline: '0.15rem' }} aria-hidden="true" />
        <button type="button" className="p-btn quiet" onClick={() => goCard(-1)} disabled={index <= 0} aria-label={t('common.previous')}>
          <IconChevronLeft size={20} />
        </button>
        <button type="button" className="p-btn quiet" onClick={() => goCard(1)} disabled={index >= cards.length - 1} aria-label={t('common.next')}>
          <IconChevronRight size={20} />
        </button>
        {info.max > info.min ? (
          <>
            <button type="button" className="p-btn" onClick={() => changeDifficulty(-1)} disabled={session.level <= info.min} title={t('present.easier')}>
              <IconArrowDown size={17} /> <span className="p-label-long">{t('present.easier')}</span>
            </button>
            <span className="p-chip" aria-live="polite">
              {mode === 'progressive' ? t('present.difficulty', { percent }) : session.level > 0 ? t('present.hintsOff') : t('present.hintsOn')}
            </span>
            <button type="button" className="p-btn" onClick={() => changeDifficulty(1)} disabled={session.level >= info.max} title={t('present.harder')}>
              <IconArrowUp size={17} /> <span className="p-label-long">{t('present.harder')}</span>
            </button>
          </>
        ) : null}
        {mode === 'reconstruction' ? (
          <button type="button" className="p-btn" onClick={() => setShowOrder((v) => !v)} aria-pressed={showOrder}>
            {showOrder ? t('present.shuffle') : t('present.showOrder')}
          </button>
        ) : null}
        <button
          type="button"
          className={hintVisible ? 'p-btn primary' : 'p-btn'}
          onClick={toggleHint}
          disabled={!hintsAllowed}
          aria-pressed={hintVisible}
          title={hintsAllowed ? `${t('present.hintTitle')} · ${labelFor.hintLanguage(t, lesson.settings.hintLanguage)} (T)` : t('present.hintUnavailable')}
        >
          <IconHint size={17} /> <span className="p-label-long">{hintVisible ? t('present.hideHint') : t('present.showHint')}</span> <span className="p-kbd">T</span>
        </button>
        <button
          type="button"
          className={session.timerEnabled ? 'p-btn primary' : 'p-btn'}
          onClick={() => {
            const nextSeconds = session.timerSeconds > 0 ? session.timerSeconds : 60;
            const enabled = !session.timerEnabled;
            if (enabled) setRemaining(remaining > 0 && session.timerSeconds === nextSeconds ? remaining : nextSeconds);
            update({ timerEnabled: enabled, timerSeconds: nextSeconds });
          }}
          title={t('present.timer')}
        >
          <IconTimer size={17} /> <span className="p-label-long">{session.timerEnabled ? `${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}` : t('present.timerStart')}</span>
        </button>
      </footer>
    </div>
  );
}

