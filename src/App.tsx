/** Application shell: routing between home and lesson stages, persistence, prefs, settings and dialogs. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeT, LOCALES, LOCALE_NAMES } from './i18n';
import { hashString, newId, newSeed } from './core/ids';
import { addLinesToLesson, emptyLesson, nowIso, rebuildPassageCards, suggestTitle, summariseLesson, type LessonSummary } from './core/lesson';
import { splitPassage, toLines } from './core/normalise';
import { createSampleLesson } from './core/sample';
import { emptySession, reconcileSession } from './core/session';
import { DEFAULT_SETTINGS, type Lesson, type Session, type UiLocale } from './core/types';
import { importFiles, type OcrLangChoice } from './import';
import { RELEASES_URL } from './config';
import { describeImportErrors, downloadTextFile, exportAllJson, exportLessonJson, importBackupJson, safeFilename } from './storage/backup';
import { store, type StorageMode } from './storage/db';
import { loadPrefs, savePrefs } from './storage/prefs';
import { Home } from './ui/Home';
import { PasteDialog, ScanDialog, UploadDialog, type UploadResult } from './ui/ImportDialogs';
import { Review, passageLinesFor } from './ui/Review';
import { Generate } from './ui/Generate';
import { Present } from './ui/Present';
import { Modal, ToastHost, type ToastMessage } from './ui/common';
import { LogoMark, IconArrowLeft, IconDownload, IconGear } from './ui/icons';

type Dialog = null | 'paste' | 'upload' | 'scan' | 'settings' | 'download';

const OCR_LANG_KEY = 'redact.ocrLang.v1';

function loadOcrLang(): OcrLangChoice {
  try {
    return localStorage.getItem(OCR_LANG_KEY) === 'eng+chi_sim' ? 'eng+chi_sim' : 'eng';
  } catch {
    return 'eng';
  }
}

export default function App() {
  const [prefs, setPrefs] = useState(() => loadPrefs());
  const t = useMemo(() => makeT(prefs.locale), [prefs.locale]);
  const [storageMode, setStorageMode] = useState<StorageMode | null>(null);
  const [summaries, setSummaries] = useState<LessonSummary[]>([]);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [saving, setSaving] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [ocrLang, setOcrLang] = useState<OcrLangChoice>(() => loadOcrLang());
  const [pendingDelete, setPendingDelete] = useState<LessonSummary | null>(null);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const toastId = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const backupInput = useRef<HTMLInputElement>(null);

  const notify = useCallback((text: string, kind: ToastMessage['kind'] = 'ok') => {
    const id = ++toastId.current;
    setToasts((list) => [...list.slice(-2), { id, text, kind }]);
    window.setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), 2600);
  }, []);

  const refreshSummaries = useCallback(async () => {
    const lessons = await store.listLessons();
    setSummaries(lessons.map(summariseLesson));
  }, []);

  // Boot: storage and saved lessons.
  useEffect(() => {
    let alive = true;
    (async () => {
      const mode = await store.init();
      if (!alive) return;
      setStorageMode(mode);
      await refreshSummaries();
    })();
    return () => {
      alive = false;
    };
  }, [refreshSummaries]);

  useEffect(() => {
    document.documentElement.lang = prefs.locale;
    document.title = `Redact — ${t('brand.tagline')}`;
  }, [prefs.locale, t]);

  useEffect(() => {
    fetch('./api/health')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setAiAvailable(Boolean(data && data.ai)))
      .catch(() => setAiAvailable(false));
  }, []);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  // Persist the open lesson (debounced) whenever it changes.
  useEffect(() => {
    if (!lesson) return;
    setSaving(true);
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const snapshot = lesson;
    saveTimer.current = window.setTimeout(async () => {
      try {
        await store.putLesson(snapshot);
        await refreshSummaries();
        setSaving(false);
      } catch {
        setSaving(false);
        setStorageMode(store.mode);
        notify(t('errors.storageUnavailable'), 'err');
      }
    }, 350);
    return () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current);
    };
  }, [lesson, notify, refreshSummaries, t]);

  // Persist the presentation session.
  useEffect(() => {
    if (!session) return;
    store.putSession(session).catch(() => undefined);
  }, [session]);

  const changeLocale = (locale: UiLocale) => {
    const next = { ...prefs, locale };
    setPrefs(next);
    savePrefs(next);
  };

  // ── opening lessons ────────────────────────────────────────────────────────
  const openLesson = useCallback(
    async (id: string) => {
      const found = await store.getLesson(id);
      if (!found) {
        notify(t('errors.notFound'), 'err');
        return;
      }
      setLesson(found);
      const saved = await store.getSession(id);
      if (saved) setSession(reconcileSession(saved, found.cards));
      else setSession(emptySession(found.id, found.mode === 'passage' ? 'passage' : 'progressive', newSeed()));
      window.scrollTo(0, 0);
    },
    [notify, t],
  );

  const beginImported = useCallback(
    async (mode: Lesson['mode'], apply: (base: Lesson) => { lesson: Lesson; added: number }) => {
      const base = emptyLesson({ mode, locale: prefs.locale });
      const { lesson: next, added } = apply(base);
      if (added === 0 && next.cards.length === 0) {
        notify(t('toast.nothingFound'), 'err');
        return;
      }
      setLesson(next);
      setSession(emptySession(next.id, mode === 'passage' ? 'passage' : 'progressive', newSeed()));
      setDialog(null);
      if (added > 0) notify(t('toast.imported', { count: added }));
    },
    [notify, prefs.locale, t],
  );

  const onPaste = async (text: string) => {
    const sourceId = newId('src');
    const capped = text.length > 20_000 ? text.slice(0, 20_000) : text;
    const source = { id: sourceId, kind: 'paste' as const, warnings: [] as string[] };
    await beginImported('vocabulary', (base) => {
      const res = addLinesToLesson(base, source, toLines(capped, sourceId));
      const lines = res.lesson.sourceLines;
      const passageLineCount = lines.length > 0 ? passageLinesFor({ ...res.lesson, sourceLines: lines }).length : 0;
      const vocabularyLike = res.lesson.terms.length >= passageLineCount || res.lesson.terms.length > 0;
      const mode: Lesson['mode'] = !vocabularyLike && passageLineCount > 0 ? 'passage' : 'vocabulary';
      let next: Lesson = { ...res.lesson, mode };
      if (mode === 'passage') next = rebuildPassageCards(next);
      return { lesson: next, added: res.addedTerms };
    });
  };

  const onUploadImport = useCallback(
    async (files: File[], opts: { onProgress: (p: import('./core/types').ImportProgress) => void; signal: AbortSignal }): Promise<UploadResult> => {
      const result = await importFiles(files, { ocrLang, signal: opts.signal, onProgress: opts.onProgress });
      if (result.files.length === 0) return result;
      let target = lesson;
      if (!target) {
        target = emptyLesson({ mode: 'vocabulary', locale: prefs.locale });
        setLesson(target);
      }
      const before = target.terms.length;
      let next = target;
      for (const file of result.files) {
        next = addLinesToLesson(next, file.source, file.lines).lesson;
      }
      const added = next.terms.length - before;
      const firstFilename = result.files[0]?.source.filename;
      if (!next.title && firstFilename) next = { ...next, title: suggestTitle(firstFilename) };
      const passageLines = next.sourceLines.filter((l) => l.forcePassage).length;
      if (next.mode === 'vocabulary' && passageLines > next.terms.length && passageLines > 0) next = rebuildPassageCards({ ...next, mode: 'passage' });
      if (next.mode === 'passage') next = rebuildPassageCards(next);
      setLesson(next);
      if (!session || session.lessonId !== next.id) setSession(emptySession(next.id, next.mode === 'passage' ? 'passage' : 'progressive', newSeed()));
      return { ...result, addedTerms: added };
    },
    [lesson, ocrLang, prefs.locale, session],
  );

  const onScanResult = (source: import('./core/types').Source, lines: import('./core/bankTypes').BankLine[]) => {
    setDialog(null);
    void beginImported('vocabulary', (base) => {
      const res = addLinesToLesson(base, source, lines);
      const next = res.lesson.title ? res.lesson : { ...res.lesson, title: t('scan.title') };
      return { lesson: next, added: res.addedTerms };
    });
  };

  const onSample = async () => {
    const sample = createSampleLesson(prefs.locale);
    setLesson(sample);
    setSession(emptySession(sample.id, 'progressive', 20261217));
    await store.putLesson(sample).catch(() => undefined);
    await refreshSummaries();
    notify(t('start.sampleHint'));
  };

  const askDelete = (summary: LessonSummary) => setPendingDelete(summary);
  const confirmDelete = async () => {
    if (!pendingDelete) return;
    await store.deleteLesson(pendingDelete.id).catch(() => undefined);
    if (lesson?.id === pendingDelete.id) {
      setLesson(null);
      setSession(null);
    }
    setPendingDelete(null);
    await refreshSummaries();
    notify(t('lesson.deleted'));
  };

  // ── stage transitions ──────────────────────────────────────────────────────
  const setStage = (stage: Lesson['stage']) => {
    if (!lesson) return;
    if (stage === 'present') {
      const ready = lesson.cards.filter((c) => c.approved && c.targetSpans.length > 0).length;
      if (ready === 0) {
        notify(t('lesson.presentNeedsCards'), 'err');
        return;
      }
    }
    setLesson({ ...lesson, stage, updatedAt: nowIso() });
  };

  const continueFromReview = () => {
    if (!lesson) return;
    let next = lesson;
    if (next.mode === 'passage') next = rebuildPassageCards(next);
    next = {
      ...next,
      terms: next.terms.filter((term) => term.display.trim().length > 0),
      stage: next.mode === 'passage' ? 'present' : 'generate',
      updatedAt: nowIso(),
    };
    setLesson(next);
    if (next.mode === 'passage') setSession(emptySession(next.id, 'passage', session?.seed ?? newSeed()));
    else if (!session || session.lessonId !== next.id) setSession(emptySession(next.id, 'progressive', newSeed()));
    window.scrollTo(0, 0);
  };

  const presentSession = (next: Session) => setSession(next);

  const exportLesson = () => {
    if (!lesson) return;
    downloadTextFile(`${safeFilename(lesson.title || 'redact-lesson')}.json`, exportLessonJson(lesson));
    notify(t('settings.backupDone'));
  };

  const exportAll = async () => {
    const all = await store.listLessons();
    downloadTextFile(`redact-backup-${new Date().toISOString().slice(0, 10)}.json`, exportAllJson(all));
    notify(t('settings.backupDone'));
  };

  const importBackupFile = async (file: File) => {
    try {
      const text = await file.text();
      const res = importBackupJson(text);
      if (!res.ok) {
        setSettingsNotice(t('settings.importFailed', { reason: describeImportErrors(res.errors) }));
        return;
      }
      for (const item of res.lessons) await store.putLesson(item);
      await refreshSummaries();
      setSettingsNotice(t('settings.imported', { count: res.lessons.length }));
    } catch (err) {
      setSettingsNotice(t('settings.importFailed', { reason: err instanceof Error ? err.message : 'unknown' }));
    }
  };

  const clearAll = async () => {
    await store.clearLessons();
    setLesson(null);
    setSession(null);
    await refreshSummaries();
    setSettingsNotice(t('settings.cleared'));
  };

  // ── render ─────────────────────────────────────────────────────────────────
  const inPresentation = Boolean(lesson && session && lesson.stage === 'present' && !dialog);

  return (
    <div className="app">
      {!online ? (
        <div className="offline-strip" role="status">
          {t('offline.banner')}
        </div>
      ) : null}
      <header className="topbar">
        <div className="wrap topbar-inner">
          <button
            type="button"
            className="brand"
            onClick={() => {
              setLesson(null);
              setSession(null);
              setDialog(null);
            }}
            aria-label="Redact"
          >
            <LogoMark />
            <span className="brand-name">Redact</span>
          </button>
          <span className="spacer" />
          <div className="top-nav">
            <div className="locale-toggle" role="group" aria-label={t('start.language')}>
              {LOCALES.map((locale) => (
                <button key={locale} type="button" aria-pressed={prefs.locale === locale} onClick={() => changeLocale(locale)} lang={locale}>
                  {locale === 'en-GB' ? 'EN' : '中文'}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-ghost btn-sm hide-sm" onClick={() => setDialog('download')} title={t('start.download')}>
              <IconDownload size={18} /> <span className="hide-sm">{t('download.title')}</span>
            </button>
            <button type="button" className="icon-btn" onClick={() => setDialog('settings')} aria-label={t('start.settings')} title={t('start.settings')}>
              <IconGear size={20} />
            </button>
          </div>
        </div>
      </header>

      {lesson && session ? (
        <main className="lesson-main">
          <div className="wrap">
            <div className="lesson-head">
              <div className="lesson-title-row">
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => {
                    setLesson(null);
                    setSession(null);
                  }}
                  aria-label={t('common.back')}
                  title={t('common.back')}
                >
                  <IconArrowLeft />
                </button>
                <input
                  className="title-input"
                  value={lesson.title}
                  placeholder={t('review.titlePlaceholder')}
                  aria-label={t('review.lessonTitle')}
                  onChange={(e) => setLesson({ ...lesson, title: e.target.value })}
                  maxLength={120}
                />
                {lesson.isSample ? <span className="chip chip-lime">{t('start.sample')}</span> : null}
                <button type="button" className="btn btn-sm btn-ghost hide-sm" onClick={exportLesson}>
                  {t('common.export')}
                </button>
                <span className="lesson-save" aria-live="polite">
                  <span className={saving ? 'save-dot busy' : 'save-dot'} />
                  {saving ? t('common.saving') : t('lesson.savedHint')}
                </span>
              </div>
              <div className="tabs" role="tablist" aria-label={t('review.title')}>
                {(['review', 'generate', 'present'] as const).map((stage, i) => (
                  <button key={stage} type="button" role="tab" className="tab" aria-selected={lesson.stage === stage} onClick={() => setStage(stage)}>
                    <span className="step">{i + 1}</span>
                    {stage === 'review' ? t('lesson.tabReview') : stage === 'generate' ? t('lesson.tabGenerate') : t('lesson.tabPresent')}
                  </button>
                ))}
              </div>
            </div>

            {lesson.stage === 'review' ? (
              <Review t={t} lesson={lesson} onChange={setLesson} onContinue={continueFromReview} storageBusy={saving} />
            ) : null}
            {lesson.stage === 'generate' ? (
              <Generate t={t} lesson={lesson} onChange={setLesson} onPresent={() => setStage('present')} />
            ) : null}
            {lesson.stage === 'present' ? <SessionLauncher t={t} lesson={lesson} onOpenReview={() => setStage('review')} /> : null}
          </div>
        </main>
      ) : (
        <Home
          t={t}
          locale={prefs.locale}
          summaries={summaries}
          storageMode={storageMode}
          onPaste={() => setDialog('paste')}
          onUpload={() => setDialog('upload')}
          onScan={() => setDialog('scan')}
          onSample={() => void onSample()}
          onOpen={(id) => void openLesson(id)}
          onDelete={askDelete}
        />
      )}

      {inPresentation && lesson && session ? (
        <Present
          t={t}
          lesson={lesson}
          session={session}
          onSession={presentSession}
          notify={notify}
          onExit={() => {
            if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
            setLesson((cur) => (cur ? { ...cur, stage: 'generate', updatedAt: nowIso() } : cur));
          }}
        />
      ) : null}

      {dialog === 'paste' ? <PasteDialog t={t} onClose={() => setDialog(null)} onSubmit={(text) => void onPaste(text)} /> : null}
      {dialog === 'upload' ? (
        <UploadDialog
          t={t}
          onClose={() => {
            setDialog(null);
            if (lesson) window.scrollTo(0, 0);
          }}
          existingFiles={lesson?.sourceIds.length ?? 0}
          ocrLang={ocrLang}
          onImport={onUploadImport}
        />
      ) : null}
      {dialog === 'scan' ? <ScanDialog t={t} ocrLang={ocrLang} onClose={() => setDialog(null)} onResult={onScanResult} /> : null}

      {dialog === 'settings' ? (
        <Modal t={t} title={t('settings.title')} onClose={() => setDialog(null)}>
          <div className="setting-block">
            <h3>{t('settings.interface')}</h3>
            <label className="field">
              <span>{t('settings.interfaceLanguage')}</span>
              <select className="select" value={prefs.locale} onChange={(e) => changeLocale(e.target.value as UiLocale)}>
                {LOCALES.map((locale) => (
                  <option key={locale} value={locale}>
                    {LOCALE_NAMES[locale]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t('scan.title')} · OCR</span>
              <select
                className="select"
                value={ocrLang}
                onChange={(e) => {
                  const value = e.target.value as OcrLangChoice;
                  setOcrLang(value);
                  try {
                    localStorage.setItem(OCR_LANG_KEY, value);
                  } catch {
                    /* ignore */
                  }
                }}
              >
                <option value="eng">English</option>
                <option value="eng+chi_sim">English + 简体中文</option>
              </select>
            </label>
          </div>
          <div className="setting-block">
            <h3>{t('settings.aiStatus')}</h3>
            <p className="muted">{aiAvailable ? t('settings.aiOn') : t('settings.aiOff')}</p>
          </div>
          <div className="setting-block">
            <h3>{t('settings.privacy')}</h3>
            <p className="muted">{t('settings.privacyText')}</p>
            {storageMode === 'memory' ? <div className="notice notice-err">{t('settings.storageError')}</div> : null}
          </div>
          <div className="setting-block">
            <h3>{t('settings.storage')}</h3>
            <div className="row">
              <button type="button" className="btn btn-sm" onClick={() => void exportAll()}>
                {t('settings.exportAll')}
              </button>
              <button type="button" className="btn btn-sm" onClick={() => backupInput.current?.click()}>
                {t('settings.importBackup')}
              </button>
              <input
                ref={backupInput}
                type="file"
                accept=".json,application/json"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) void importBackupFile(file);
                }}
              />
            </div>
            {settingsNotice ? <div className="notice notice-info">{settingsNotice}</div> : null}
          </div>
          <div className="setting-block">
            <h3>{t('settings.danger')}</h3>
            <button
              type="button"
              className="btn btn-danger btn-sm"
              onClick={() => {
                if (window.confirm(t('settings.clearConfirm'))) void clearAll();
              }}
            >
              {t('settings.clearAll')}
            </button>
          </div>
        </Modal>
      ) : null}

      {dialog === 'download' ? (
        <Modal t={t} title={t('download.title')} onClose={() => setDialog(null)}>
          <p className="muted">{t('download.intro')}</p>
          <div className="dl-grid">
            <div className="dl-cell">
              <b>{t('download.windows')}</b>
              <span>{t('download.windowsHint')}</span>
            </div>
            <div className="dl-cell">
              <b>{t('download.mac')}</b>
              <span>{t('download.macHint')}</span>
            </div>
            <div className="dl-cell">
              <b>{t('download.linux')}</b>
              <span>{t('download.linuxHint')}</span>
            </div>
          </div>
          {RELEASES_URL ? (
            <div className="row">
              <a className="btn btn-primary" href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
                <IconDownload size={18} /> {t('download.getFrom')}
              </a>
              <a className="link-btn" href={RELEASES_URL} target="_blank" rel="noopener noreferrer">
                {t('download.releases')} <span aria-hidden="true">↗</span>
              </a>
            </div>
          ) : (
            <p className="faint">{t('download.noBuild')}</p>
          )}
          <p className="faint">{t('download.note')}</p>
          <p className="faint">{t('download.offline')}</p>
        </Modal>
      ) : null}

      {pendingDelete ? (
        <Modal
          t={t}
          title={t('common.delete')}
          onClose={() => setPendingDelete(null)}
          footer={
            <>
              <button type="button" className="btn btn-ghost" onClick={() => setPendingDelete(null)}>
                {t('common.cancel')}
              </button>
              <button type="button" className="btn btn-danger" onClick={() => void confirmDelete()}>
                {t('common.delete')}
              </button>
            </>
          }
        >
          <p>{t('lesson.deleteConfirm', { title: pendingDelete.title || t('lesson.untitled') })}</p>
        </Modal>
      ) : null}

      <ToastHost toasts={toasts} />
    </div>
  );
}

/** Present tab placeholder behind the full-screen presentation overlay: shows readiness and a way back. */
function SessionLauncher({ t, lesson, onOpenReview }: { t: ReturnType<typeof makeT>; lesson: Lesson; onOpenReview: () => void }) {
  const ready = lesson.cards.filter((c) => c.approved && c.targetSpans.length > 0).length;
  return (
    <div className="panel">
      <p>{t('generate.presentCount', { count: ready })}</p>
      <p className="faint">{t('present.chooserHelp')}</p>
      <div className="row">
        <button type="button" className="btn" onClick={onOpenReview}>
          {t('lesson.tabReview')}
        </button>
      </div>
    </div>
  );
}

/** Exposed for unit tests that want deterministic ids in fixtures. */
export { hashString, DEFAULT_SETTINGS, newId, splitPassage };
