/**
 * JSON backup export and import (blueprint §09 "Persistence and migration", T15).
 * One lesson exports as a single lesson object; "export all" exports an envelope with a lessons array.
 * Imports are bounded (3 MB) and validated before anything is written.
 */
import {
  MAX_EXPORT_BYTES,
  parseLessonExport,
  validateLessonExport,
} from '../core/validate';
import type { Lesson } from '../core/types';

export interface BackupEnvelope {
  kind: 'redact-backup';
  schemaVersion: 1;
  exportedAt: string;
  lessons: Lesson[];
}

export function exportLessonJson(lesson: Lesson): string {
  return JSON.stringify(lesson, null, 2);
}

export function exportAllJson(lessons: Lesson[], now: Date = new Date()): string {
  const envelope: BackupEnvelope = { kind: 'redact-backup', schemaVersion: 1, exportedAt: now.toISOString(), lessons };
  return JSON.stringify(envelope, null, 2);
}

export type ImportResult = { ok: true; lessons: Lesson[] } | { ok: false; errors: string[] };

/** Accept a single exported lesson or an "export all" envelope. Every lesson must validate. */
export function importBackupJson(json: string, now: Date = new Date()): ImportResult {
  if (typeof json !== 'string') return { ok: false, errors: ['not-text'] };
  const bytes = new TextEncoder().encode(json).length;
  if (bytes > MAX_EXPORT_BYTES) return { ok: false, errors: ['file-too-large'] };
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return { ok: false, errors: ['invalid-json'] };
  }
  if (typeof raw === 'object' && raw !== null && (raw as { kind?: unknown }).kind === 'redact-backup') {
    const env = raw as Partial<BackupEnvelope>;
    if (env.schemaVersion !== 1 || !Array.isArray(env.lessons)) return { ok: false, errors: ['invalid-backup'] };
    if (env.lessons.length > 500) return { ok: false, errors: ['too-many-lessons'] };
    const lessons: Lesson[] = [];
    for (const item of env.lessons) {
      const res = validateLessonExport(item, now);
      if (!res.ok) return { ok: false, errors: res.errors };
      lessons.push(res.lesson);
    }
    return { ok: true, lessons };
  }
  const single = parseLessonExport(json);
  return single.ok ? { ok: true, lessons: [single.lesson] } : { ok: false, errors: single.errors };
}

/** Turn validation error codes into short, human-readable reasons for the UI. */
export function describeImportErrors(errors: string[]): string {
  const first = errors[0] ?? 'unknown';
  const [code, detail] = first.split(':');
  switch (code) {
    case 'unsupported-schema-version':
      return `unsupported version ${detail ?? ''}`.trim();
    case 'file-too-large':
      return 'file is larger than 3 MB';
    case 'invalid-json':
      return 'not valid JSON';
    case 'too-many-lessons':
      return 'more than 500 lessons';
    case 'not-an-object':
      return 'not a Redact lesson file';
    case 'missing-id':
      return 'the lesson has no id';
    case 'terms-not-array':
    case 'cards-not-array':
      return 'the lesson structure is incomplete';
    case 'invalid-term':
      return 'a vocabulary term is malformed';
    case 'invalid-card':
    case 'invalid-card-spans':
      return 'a sentence has a broken target phrase';
    default:
      return first;
  }
}

/** Trigger a browser download of a text file. */
export function downloadTextFile(filename: string, text: string, mime = 'application/json'): void {
  const blob = new Blob([text], { type: mime + ';charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function safeFilename(title: string, fallback = 'redact-lesson'): string {
  const cleaned = title
    .normalize('NFC')
    .replace(/[\\/:*?"<>|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60);
  return cleaned || fallback;
}
