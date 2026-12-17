/** Shared UI primitives: accessible modal, toast host, relative time formatting. */
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Translate } from '../i18n';
import { IconX } from './icons';

export function Modal(props: {
  title: string;
  onClose: () => void;
  t: Translate;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { title, onClose, t, children, footer, wide } = props;
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRef.current();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus?.();
    };
  }, []);

  return createPortal(
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={wide ? 'modal modal-wide' : 'modal'} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={panelRef}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t('common.close')}>
            <IconX />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

export interface ToastMessage {
  id: number;
  text: string;
  kind?: 'ok' | 'err';
}

export function ToastHost({ toasts }: { toasts: ToastMessage[] }) {
  if (toasts.length === 0) return null;
  return createPortal(
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div key={toast.id} className={toast.kind === 'err' ? 'toast err' : 'toast'}>
          {toast.text}
        </div>
      ))}
    </div>,
    document.body,
  );
}

/** Short relative time such as "2 h ago" / "昨天" using Intl when available. */
export function relativeTime(iso: string, locale: string, now: Date = new Date()): string {
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';
  const diffSeconds = Math.round((then.getTime() - now.getTime()) / 1000);
  const abs = Math.abs(diffSeconds);
  const rtf = typeof Intl !== 'undefined' && 'RelativeTimeFormat' in Intl ? new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }) : null;
  const pick = (): [number, Intl.RelativeTimeFormatUnit] => {
    if (abs < 60) return [diffSeconds, 'second'];
    if (abs < 3600) return [Math.round(diffSeconds / 60), 'minute'];
    if (abs < 86400) return [Math.round(diffSeconds / 3600), 'hour'];
    if (abs < 86400 * 30) return [Math.round(diffSeconds / 86400), 'day'];
    return [Math.round(diffSeconds / (86400 * 30)), 'month'];
  };
  const [value, unit] = pick();
  if (rtf) {
    try {
      return rtf.format(value, unit);
    } catch {
      /* fall through */
    }
  }
  return then.toLocaleDateString(locale);
}
