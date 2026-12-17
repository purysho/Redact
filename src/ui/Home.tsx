/** Start screen: paste, upload, scan, sample lesson and recent lessons. */
import type { Translate } from '../i18n';
import type { LessonSummary } from '../core/lesson';
import type { StorageMode } from '../storage/db';
import { relativeTime } from './common';
import { IconPaste, IconUpload, IconScan, IconTrash, IconPlay } from './icons';

export interface HomeProps {
  t: Translate;
  locale: string;
  summaries: LessonSummary[];
  storageMode: StorageMode | null;
  onPaste: () => void;
  onUpload: () => void;
  onScan: () => void;
  onSample: () => void;
  onOpen: (id: string) => void;
  onDelete: (summary: LessonSummary) => void;
}

export function Home(props: HomeProps) {
  const { t, locale, summaries, storageMode, onPaste, onUpload, onScan, onSample, onOpen, onDelete } = props;
  const sorted = [...summaries].sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));

  return (
    <main className="home-main">
      <div className="wrap">
        <section className="hero">
          <h1>
            Remember what <span className="redacted-word">disappears</span>.
          </h1>
          <p>{t('brand.value')}</p>
        </section>

        <section className="action-grid" aria-label={t('start.heading')}>
          <button type="button" className="action-card primary" onClick={onPaste}>
            <span className="action-icon">
              <IconPaste size={26} />
            </span>
            <span className="action-title">{t('start.paste')}</span>
            <span className="action-hint">{t('start.pasteHint')}</span>
          </button>
          <button type="button" className="action-card" onClick={onUpload}>
            <span className="action-icon">
              <IconUpload size={26} />
            </span>
            <span className="action-title">{t('start.upload')}</span>
            <span className="action-hint">{t('start.uploadHint')}</span>
          </button>
          <button type="button" className="action-card" onClick={onScan}>
            <span className="action-icon">
              <IconScan size={26} />
            </span>
            <span className="action-title">{t('start.scan')}</span>
            <span className="action-hint">{t('start.scanHint')}</span>
          </button>
        </section>

        <section className="home-lower">
          <div>
            <h2 className="section-title">
              <span>{t('start.recent')}</span>
              {sorted.length > 0 ? <span className="faint">{sorted.length}</span> : null}
            </h2>
            {sorted.length === 0 ? (
              <div className="empty-panel">{t('start.noRecent')}</div>
            ) : (
              <div className="recent-list">
                {sorted.map((lesson) => (
                  <div className="recent-item" key={lesson.id}>
                    <button type="button" className="recent-open" onClick={() => onOpen(lesson.id)}>
                      <span className="recent-title">{lesson.title || t('lesson.untitled')}</span>
                      <span className="recent-meta">
                        <span className="chip">{lesson.mode === 'passage' ? t('review.modePassage') : t('review.modeVocabulary')}</span>
                        <span>{t('start.terms', { count: lesson.terms })}</span>
                        <span>·</span>
                        <span>{t('start.cards', { count: lesson.cards })}</span>
                        <span>·</span>
                        <span>{relativeTime(lesson.updatedAt, locale)}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      onClick={() => onDelete(lesson)}
                      aria-label={`${t('common.delete')} — ${lesson.title || t('lesson.untitled')}`}
                      title={t('common.delete')}
                    >
                      <IconTrash size={18} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <aside className="stack">
            <button type="button" className="sample-panel" onClick={onSample}>
              <span className="chip chip-lime" style={{ justifySelf: 'start' }}>
                {t('review.suggested')}
              </span>
              <h3>{t('start.sample')}</h3>
              <p>{t('start.sampleHint')}</p>
              <span className="sample-bars" aria-hidden="true">
                <i style={{ width: 46 }} />
                <i style={{ width: 28 }} />
                <i style={{ width: 64 }} />
                <i style={{ width: 18 }} />
                <i style={{ width: 36 }} />
              </span>
              <span className="row" style={{ marginTop: '0.4rem', color: '#A3E635', fontWeight: 700, fontSize: '0.9rem' }}>
                <IconPlay size={16} /> {t('present.ready')}
              </span>
            </button>
            {storageMode === 'memory' ? <div className="notice notice-err">{t('start.storageFailed')}</div> : null}
            {storageMode === 'local' ? <div className="notice notice-info">{t('offline.savedLocal')}</div> : null}
          </aside>
        </section>

        <footer className="home-foot">
          <span>{t('download.offline')}</span>
          <span>·</span>
          <span>{t('offline.savedLocal')}</span>
        </footer>
      </div>
    </main>
  );
}
