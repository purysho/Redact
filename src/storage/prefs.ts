/**
 * Preferences (interface locale, spelling) live in localStorage only — lessons never do.
 */
import type { UiLocale } from '../core/types';
import { LOCALES } from '../i18n';

const KEY = 'redact.prefs.v1';

export interface Prefs {
  locale: UiLocale;
  /** Version of the data format; kept so preferences can migrate later. */
  v: 1;
}

export function defaultPrefs(): Prefs {
  let locale: UiLocale = 'en-GB';
  try {
    if (typeof navigator !== 'undefined' && /^zh\b/i.test(navigator.language ?? '')) locale = 'zh-Hans';
  } catch {
    /* ignore */
  }
  return { locale, v: 1 };
}

export function loadPrefs(): Prefs {
  const fallback = defaultPrefs();
  try {
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Prefs>;
    const locale = LOCALES.includes(parsed.locale as UiLocale) ? (parsed.locale as UiLocale) : fallback.locale;
    return { locale, v: 1 };
  } catch {
    return fallback;
  }
}

export function savePrefs(prefs: Prefs): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* preferences are non-critical */
  }
}

export function prefersReducedMotion(): boolean {
  try {
    return typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
