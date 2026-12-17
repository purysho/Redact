/** Paste, upload and camera-scan dialogs. All three end in the same place: bank lines added to a lesson. */
import { useCallback, useEffect, useRef, useState, type DragEvent } from 'react';
import type { Translate } from '../i18n';
import type { BankLine } from '../core/bankTypes';
import { MAX_SOURCE_TEXT } from '../core/lesson';
import type { ImportProgress, Source } from '../core/types';
import {
  ImportError,
  canvasToBlob,
  decodeImage,
  importScan,
  renderImageToCanvas,
  sniffImage,
  type ImportBatchResult,
  type ImportFailure,
  type OcrLangChoice,
} from '../import';
import { Modal } from './common';
import { IconCamera, IconCheck, IconImage, IconRotate, IconScan, IconUpload, IconX } from './icons';

const MAX_CHARS = MAX_SOURCE_TEXT;

export function failureText(t: Translate, failure: ImportFailure): string {
  const raw = t('errors.generic', { reason: failure.detail ?? failure.code });
  const key = `errors.${failure.code}`;
  const text = t(key, { name: failure.filename });
  if (text !== key) return text;
  return raw;
}

// ── Paste ────────────────────────────────────────────────────────────────────

export function PasteDialog(props: { t: Translate; onClose: () => void; onSubmit: (text: string) => void }) {
  const { t, onClose, onSubmit } = props;
  const [text, setText] = useState('');
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  const trimmed = text.trim();
  const truncated = text.length > MAX_CHARS;
  return (
    <Modal
      t={t}
      title={t('paste.title')}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="button" className="btn btn-primary" disabled={!trimmed} onClick={() => onSubmit(text)}>
            {t('common.continue')}
          </button>
        </>
      }
    >
      <label className="field">
        <span>{t('paste.label')}</span>
        <textarea
          ref={ref}
          className="textarea"
          rows={11}
          spellCheck={false}
          placeholder={t('paste.placeholder')}
          value={text}
          onChange={(e) => setText(e.target.value)}
          lang="en"
        />
      </label>
      <p className="faint">{t('paste.help')}</p>
      {truncated ? <div className="notice notice-warn">{t('paste.truncated')}</div> : null}
      <div className="faint" style={{ textAlign: 'right' }}>
        {Math.min(text.length, MAX_CHARS).toLocaleString()} / {MAX_CHARS.toLocaleString()}
      </div>
    </Modal>
  );
}

// ── Upload ───────────────────────────────────────────────────────────────────

export interface UploadImportOptions {
  onProgress: (progress: ImportProgress) => void;
  signal: AbortSignal;
}

/** Import result plus how many vocabulary terms were actually added to the lesson. */
export type UploadResult = ImportBatchResult & { addedTerms?: number; cancelled?: boolean };

export function UploadDialog(props: {
  t: Translate;
  onClose: () => void;
  existingFiles: number;
  ocrLang: OcrLangChoice;
  onImport: (files: File[], opts: UploadImportOptions) => Promise<UploadResult>;
}) {
  const { t, onClose, existingFiles, ocrLang, onImport } = props;
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<ImportProgress | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [over, setOver] = useState(false);
  const [fatal, setFatal] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const aliveRef = useRef(true);
  const langRef = useRef(ocrLang);
  langRef.current = ocrLang;

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const run = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0 || busy) return;
      setFatal(null);
      setResult(null);
      setBusy(true);
      setProgress(null);
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const res = await onImport(fileList, {
          signal: controller.signal,
          onProgress: (p) => {
            if (aliveRef.current) setProgress(p);
          },
        });
        if (aliveRef.current) setResult(res);
      } catch (err) {
        if (aliveRef.current) setFatal(err instanceof Error ? err.message : String(err));
      } finally {
        abortRef.current = null;
        if (aliveRef.current) {
          setBusy(false);
          setProgress(null);
        }
      }
    },
    [busy, onImport],
  );

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    if (busy) return;
    void run(Array.from(e.dataTransfer.files));
  };

  const accepted = result?.files.length ?? 0;
  const failures = result?.errors ?? [];
  const progressLabel = progress
    ? progress.stage === 'ocr'
      ? t('upload.ocrProgress', { file: progress.file ?? '', index: progress.fileIndex || 1, count: progress.fileCount || 1 })
      : t('upload.progress', { file: progress.file ?? '', index: progress.fileIndex, count: progress.fileCount })
    : '';

  return (
    <Modal
      t={t}
      title={t('upload.title')}
      onClose={busy ? () => abortRef.current?.abort() : onClose}
      wide
      footer={
        busy ? (
          <button type="button" className="btn btn-ghost" onClick={() => abortRef.current?.abort()}>
            {t('common.cancel')}
          </button>
        ) : (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.close')}
            </button>
            {result && accepted > 0 ? (
              <button type="button" className="btn btn-primary" onClick={onClose}>
                {t('common.continue')}
              </button>
            ) : null}
          </>
        )
      }
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="sr-only"
        accept=".txt,.text,.md,.csv,.tsv,.docx,.pdf,.png,.jpg,.jpeg,.webp,.bmp,text/plain,text/csv,application/pdf,image/*"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void run(files);
        }}
      />
      {!busy && !result ? (
        <div
          className={over ? 'dropzone over' : 'dropzone'}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          <IconUpload size={30} />
          <p style={{ fontWeight: 700, color: 'var(--ink)' }}>{t('upload.drop')}</p>
          <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
            {t('upload.choose')}
          </button>
        </div>
      ) : null}

      {busy ? (
        <div className="stack" style={{ gap: '0.5rem' }}>
          <p>{progressLabel || t('common.loading')}</p>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round((progress?.fraction ?? 0) * 100)}>
            <i style={{ width: `${Math.round((progress?.fraction ?? 0.04) * 100)}%` }} />
          </div>
          <p className="faint">{t('upload.help')}</p>
        </div>
      ) : null}

      {result ? (
        <div className="stack">
          {accepted > 0 && (result.addedTerms ?? 0) > 0 ? (
            <div className="notice notice-info" style={{ alignItems: 'center' }}>
              <IconCheck size={18} />
              <span style={{ fontWeight: 700 }}>{t('toast.imported', { count: result.addedTerms ?? 0 })}</span>
            </div>
          ) : null}
          {accepted > 0 && (result.addedTerms ?? 0) === 0 && failures.length === 0 ? (
            <div className="notice notice-warn">{t('upload.empty')}</div>
          ) : null}
          {failures.length === 0 && accepted === 0 && !result.cancelled ? (
            <div className="notice notice-warn">{t('upload.empty')}</div>
          ) : null}
          {result.cancelled && accepted === 0 ? <div className="notice notice-warn">{t('common.cancel')}</div> : null}
          {failures.length > 0 ? (
            <div className="notice notice-err" style={{ display: 'grid' }}>
              <ul className="error-list">
                {failures.map((f, i) => (
                  <li key={`${f.filename}-${i}`}>
                    <IconX size={16} style={{ marginTop: 3, flex: 'none' }} />
                    <span>{failureText(t, f)}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {!busy ? (
            <div className="row">
              {accepted > 0 ? (
                <button type="button" className="btn" onClick={() => inputRef.current?.click()}>
                  <IconUpload size={18} /> {t('upload.choose')}
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => inputRef.current?.click()}>
                  <IconUpload size={18} /> {t('upload.choose')}
                </button>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {fatal ? <div className="notice notice-err">{t('errors.generic', { reason: fatal })}</div> : null}
      <p className="faint">
        {t('upload.help')} {existingFiles > 0 ? `(${t('common.selected', { count: existingFiles })})` : ''}
      </p>
    </Modal>
  );
}

// ── Scan ─────────────────────────────────────────────────────────────────────

type ScanPhase = 'idle' | 'camera' | 'adjust' | 'scanning';

interface CropFrac {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function ScanDialog(props: {
  t: Translate;
  ocrLang: OcrLangChoice;
  onClose: () => void;
  onResult: (source: Source, lines: BankLine[]) => void;
}) {
  const { t, ocrLang, onClose, onResult } = props;
  const [phase, setPhase] = useState<ScanPhase>('idle');
  const [notice, setNotice] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [rotate, setRotate] = useState<0 | 90 | 180 | 270>(0);
  const [crop, setCrop] = useState<CropFrac | null>(null);
  const [fraction, setFraction] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const blobRef = useRef<Blob | null>(null);
  const previewHostRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const aliveRef = useRef(true);
  const langRef = useRef(ocrLang);
  langRef.current = ocrLang;

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      stopCamera();
      abortRef.current?.abort();
    };
  }, [stopCamera]);

  useEffect(() => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Live camera preview.
  useEffect(() => {
    if (phase !== 'camera') return;
    let cancelled = false;
    (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera api');
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch {
        if (!cancelled) {
          setNotice(t('scan.cameraDenied'));
          setPhase('idle');
        }
      }
    })();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [phase, stopCamera, t]);

  // Render the rotated preview into the host element.
  useEffect(() => {
    if (phase !== 'adjust' || !blobRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const decoded = await decodeImage(blobRef.current as Blob);
        const canvas = await renderRotated(decoded, rotate);
        if ('close' in decoded && typeof (decoded as ImageBitmap).close === 'function') (decoded as ImageBitmap).close();
        if (cancelled || !previewHostRef.current) return;
        previewHostRef.current.replaceChildren(canvas);
      } catch {
        if (!cancelled) setError(t('errors.imageInvalid', { name: 'photo' }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [phase, rotate, photoUrl, t]);

  const takePhoto = async (blob: Blob, name: string) => {
    const head = new Uint8Array(await blob.slice(0, 16).arrayBuffer());
    if (!sniffImage(head)) {
      setNotice(t('errors.imageInvalid', { name }));
      return;
    }
    blobRef.current = blob;
    setError(null);
    setNotice(null);
    setRotate(0);
    setCrop(null);
    setPhotoUrl(URL.createObjectURL(blob));
    setPhase('adjust');
  };

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92);
    stopCamera();
    await takePhoto(blob, 'camera.jpg');
  };

  // Pointer crop selection (fractions of the displayed preview = fractions of the rotated image).
  const fracFromEvent = (clientX: number, clientY: number) => {
    const rect = previewHostRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: 0, y: 0 };
    return { x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)), y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)) };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'adjust') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStart.current = fracFromEvent(e.clientX, e.clientY);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const p = fracFromEvent(e.clientX, e.clientY);
    const s = dragStart.current;
    setCrop({ x: Math.min(s.x, p.x), y: Math.min(s.y, p.y), width: Math.abs(p.x - s.x), height: Math.abs(p.y - s.y) });
  };
  const onPointerUp = () => {
    if (!dragStart.current) return;
    dragStart.current = null;
    setCrop((c) => (c && c.width > 0.04 && c.height > 0.04 ? c : null));
  };

  const scan = async () => {
    if (!blobRef.current || phase === 'scanning') return;
    setPhase('scanning');
    setError(null);
    setFraction(0);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const goodCrop = crop && crop.width > 0.04 && crop.height > 0.04 ? crop : undefined;
      const res = await importScan(blobRef.current, {
        filename: 'scan',
        rotate,
        crop: goodCrop,
        ocrLang: langRef.current,
        signal: controller.signal,
        onProgress: (f) => {
          if (aliveRef.current) setFraction(f);
        },
      });
      if (aliveRef.current) onResult(res.source, res.lines);
    } catch (err) {
      if (!aliveRef.current) return;
      const code = err instanceof ImportError ? err.code : 'ocrFailed';
      setError(t(`errors.${code}`, { name: 'photo' }));
      setPhase('adjust');
    } finally {
      abortRef.current = null;
    }
  };

  const title = t('scan.title');
  return (
    <Modal
      t={t}
      title={title}
      onClose={phase === 'scanning' ? () => abortRef.current?.abort() : onClose}
      wide
      footer={
        phase === 'idle' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn" onClick={() => inputRef.current?.click()}>
              <IconImage size={18} /> {t('scan.chooseImage')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => { setNotice(null); setPhase('camera'); }}>
              <IconCamera size={18} /> {t('scan.openCamera')}
            </button>
          </>
        ) : phase === 'camera' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => setPhase('idle')}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void capture()}>
              <IconCamera size={18} /> {t('scan.capture')}
            </button>
          </>
        ) : phase === 'adjust' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={() => { setPhase('idle'); setPhotoUrl(null); blobRef.current = null; }}>
              {t('scan.retake')}
            </button>
            {crop ? (
              <button type="button" className="btn btn-ghost" onClick={() => setCrop(null)}>
                {t('scan.resetCrop')}
              </button>
            ) : null}
            <button type="button" className="btn btn-primary" onClick={() => void scan()}>
              <IconScan size={18} /> {crop ? t('scan.applyCrop') : t('scan.title')}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => abortRef.current?.abort()}>
            {t('common.cancel')}
          </button>
        )
      }
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/bmp"
        className="sr-only"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void takePhoto(file, file.name);
        }}
      />

      {notice ? <div className="notice notice-warn">{notice}</div> : null}
      {error ? <div className="notice notice-err">{error}</div> : null}

      {phase === 'idle' ? (
        <div className="stack">
          <p className="muted">{t('scan.help')}</p>
          <div className="notice notice-info">{t('download.offline')}</div>
        </div>
      ) : null}

      {phase === 'camera' ? (
        <div className="scan-stage">
          <video ref={videoRef} playsInline muted aria-label={t('scan.title')} />
        </div>
      ) : null}

      {phase === 'adjust' && photoUrl ? (
        <div className="stack" style={{ justifyItems: 'center' }}>
          <div
            ref={surfaceRef}
            className="crop-surface"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <div ref={previewHostRef} className="scan-stage" style={{ minHeight: 0, background: '#000', borderRadius: 0 }} />
            {crop ? (
              <div
                className="crop-box"
                style={{ left: `${crop.x * 100}%`, top: `${crop.y * 100}%`, width: `${crop.width * 100}%`, height: `${crop.height * 100}%` }}
              />
            ) : null}
          </div>
          <div className="row" style={{ justifyContent: 'center' }}>
            <button type="button" className="btn btn-sm" onClick={() => setRotate(((rotate + 90) % 360) as 0 | 90 | 180 | 270)}>
              <IconRotate size={16} /> {t('scan.rotate')}
            </button>
            <span className="faint">{crop ? t('scan.crop') : t('scan.cropHint')}</span>
          </div>
        </div>
      ) : null}

      {phase === 'scanning' ? (
        <div className="stack" style={{ gap: '0.5rem' }}>
          <p>
            <b>{t('scan.scanning')}</b>
          </p>
          <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fraction * 100)}>
            <i style={{ width: `${Math.max(4, Math.round(fraction * 100))}%` }} />
          </div>
          <p className="faint">{t('download.offline')}</p>
        </div>
      ) : null}
    </Modal>
  );
}

/** Rotate the decoded photo for the preview and keep it at a comfortable on-screen size. */
async function renderRotated(src: CanvasImageSource & { width?: number; height?: number }, rotate: 0 | 90 | 180 | 270): Promise<HTMLCanvasElement> {
  return renderImageToCanvas(src as never, { rotate, maxSide: 1400 });
}
