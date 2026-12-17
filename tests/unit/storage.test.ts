import { beforeEach, describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { LessonStore, StorageError, type StorageLike } from '../../src/storage/db';
import { exportAllJson, exportLessonJson, importBackupJson, describeImportErrors, safeFilename } from '../../src/storage/backup';
import { createSampleLesson } from '../../src/core/sample';
import { emptySession } from '../../src/core/session';
import { defaultPrefs, loadPrefs, savePrefs } from '../../src/storage/prefs';

function memLocal(): StorageLike & { dump: () => Record<string, string> } {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
    dump: () => Object.fromEntries(map),
  };
}

describe('LessonStore with IndexedDB', () => {
  let store: LessonStore;
  beforeEach(() => {
    store = new LessonStore({ factory: new IDBFactory(), local: memLocal() });
  });

  it('opens IndexedDB and saves, lists, loads and deletes lessons', async () => {
    expect(await store.init()).toBe('indexeddb');
    const a = createSampleLesson('en-GB');
    const b = { ...createSampleLesson('zh-Hans'), id: 'lesson_b', title: '第二课' };
    await store.putLesson(a);
    await store.putLesson(b);
    const list = await store.listLessons();
    expect(list.map((l) => l.id).sort()).toEqual([a.id, 'lesson_b'].sort());
    expect((await store.getLesson(a.id))?.terms.length).toBe(10);
    await store.deleteLesson(a.id);
    expect(await store.getLesson(a.id)).toBeNull();
    expect((await store.listLessons()).length).toBe(1);
    await store.clearLessons();
    expect(await store.listLessons()).toEqual([]);
  });

  it('keeps presentation sessions separately and removes them with the lesson', async () => {
    const lesson = createSampleLesson('en-GB');
    await store.putLesson(lesson);
    const session = { ...emptySession(lesson.id, 'progressive', 42), cardIndex: 3, revealedIdsByCard: { c1: ['p1', 'p2'] } };
    await store.putSession(session);
    expect(await store.getSession(lesson.id)).toMatchObject({ cardIndex: 3, seed: 42, revealedIdsByCard: { c1: ['p1', 'p2'] } });
    await store.deleteSession(lesson.id);
    expect(await store.getSession(lesson.id)).toBeNull();
    await store.putSession(session);
    await store.deleteLesson(lesson.id);
    expect(await store.getSession(lesson.id)).toBeNull();
  });

  it('ignores corrupt or foreign records instead of returning them', async () => {
    await store.init();
    // Write a non-lesson record straight into the fallback and confirm it is filtered out.
    const local = memLocal();
    local.setItem('redact.store.v1.lessons.bad', '{"id":"bad"}');
    local.setItem('redact.store.v1.lessons.broken', '{not json');
    const fallbackStore = new LessonStore({ factory: null, local });
    expect(await fallbackStore.listLessons()).toEqual([]);
  });

  it('surfaces a quota failure as a StorageError with code quota', async () => {
    const base = memLocal();
    const failing: StorageLike = {
      getItem: (k) => base.getItem(k),
      setItem: (k, v) => {
        // The probe key must still work so the store settles on localStorage, then lesson writes fail.
        if (k.includes('.lessons.')) {
          const err = new Error('full');
          err.name = 'QuotaExceededError';
          throw err;
        }
        base.setItem(k, v);
      },
      removeItem: (k) => base.removeItem(k),
      key: (i) => base.key(i),
      get length() {
        return base.length;
      },
    };
    const s = new LessonStore({ factory: null, local: failing });
    expect(await s.init()).toBe('local');
    await expect(s.putLesson(createSampleLesson('en-GB'))).rejects.toBeInstanceOf(StorageError);
    await expect(s.putLesson(createSampleLesson('en-GB'))).rejects.toMatchObject({ code: 'quota' });
  });
});

describe('LessonStore without IndexedDB', () => {
  it('falls back to localStorage-like storage and reports mode "local"', async () => {
    const local = memLocal();
    const s = new LessonStore({ factory: null, local });
    expect(await s.init()).toBe('local');
    const lesson = createSampleLesson('en-GB');
    await s.putLesson(lesson);
    expect(await s.getLesson(lesson.id)).toMatchObject({ id: lesson.id });
    expect(Object.keys(local.dump()).some((k) => k.startsWith('redact.store.v1.lessons.'))).toBe(true);
    await s.deleteLesson(lesson.id);
    expect(await s.getLesson(lesson.id)).toBeNull();
  });

  it('degrades to memory when local storage throws, so the lesson still works for this session', async () => {
    const broken: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => undefined,
      key: () => null,
      length: 0,
    };
    const s = new LessonStore({ factory: null, local: broken });
    // Mode "memory" is what the interface shows as "cannot save lessons"; data survives until the tab closes.
    expect(await s.init()).toBe('memory');
    const lesson = createSampleLesson('en-GB');
    await s.putLesson(lesson);
    expect((await s.getLesson(lesson.id))?.id).toBe(lesson.id);
    expect((await s.listLessons()).map((l) => l.id)).toContain(lesson.id);
  });
});

describe('backup export and import', () => {
  it('round-trips a single lesson', () => {
    const lesson = createSampleLesson('en-GB');
    const res = importBackupJson(exportLessonJson(lesson));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.lessons.length).toBe(1);
      expect(res.lessons[0].id).toBe(lesson.id);
      expect(res.lessons[0].cards.length).toBe(lesson.cards.length);
    }
  });

  it('round-trips an export-all envelope', () => {
    const lessons = [createSampleLesson('en-GB'), { ...createSampleLesson('zh-Hans'), id: 'lesson_two' }];
    const json = exportAllJson(lessons);
    expect(JSON.parse(json)).toMatchObject({ kind: 'redact-backup', schemaVersion: 1 });
    const res = importBackupJson(json);
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.lessons.map((l) => l.id)).toEqual(lessons.map((l) => l.id));
  });

  it('rejects broken backups, wrong versions, oversized files and envelopes with one bad lesson', () => {
    expect(importBackupJson('nope')).toEqual({ ok: false, errors: ['invalid-json'] });
    expect(importBackupJson(JSON.stringify({ kind: 'redact-backup', schemaVersion: 2, lessons: [] }))).toEqual({ ok: false, errors: ['invalid-backup'] });
    expect(importBackupJson(JSON.stringify({ kind: 'redact-backup', schemaVersion: 1, lessons: 'x' }))).toEqual({ ok: false, errors: ['invalid-backup'] });
    const lesson = createSampleLesson('en-GB');
    const bad = { ...lesson, schemaVersion: 9 };
    const env = importBackupJson(JSON.stringify({ kind: 'redact-backup', schemaVersion: 1, lessons: [lesson, bad] }));
    expect(env.ok).toBe(false);
    if (!env.ok) expect(env.errors[0]).toBe('unsupported-schema-version:9');
    expect(importBackupJson('{"x":"' + 'y'.repeat(3 * 1024 * 1024 + 5) + '"}').ok).toBe(false);
  });

  it('describes import errors in plain words', () => {
    expect(describeImportErrors(['unsupported-schema-version:3'])).toBe('unsupported version 3');
    expect(describeImportErrors(['invalid-json'])).toBe('not valid JSON');
    expect(describeImportErrors(['file-too-large'])).toBe('file is larger than 3 MB');
    expect(describeImportErrors([])).toBe('unknown');
  });

  it('makes safe file names', () => {
    expect(safeFilename('Unit 3: Fire & Flood / review?')).toBe('Unit 3 Fire & Flood review');
    expect(safeFilename('   ')).toBe('redact-lesson');
  });
});

describe('preferences', () => {
  it('defaults to British English (or Chinese for a Chinese browser) and persists the chosen locale', () => {
    const hadStorage = 'localStorage' in globalThis;
    const previous = (globalThis as { localStorage?: unknown }).localStorage;
    const fake = memLocal();
    Object.defineProperty(globalThis, 'localStorage', { value: fake, configurable: true, writable: true });
    try {
      expect(defaultPrefs().locale).toBe('en-GB');
      savePrefs({ locale: 'zh-Hans', v: 1 });
      expect(loadPrefs()).toEqual({ locale: 'zh-Hans', v: 1 });
      savePrefs({ locale: 'xx' as never, v: 1 });
      expect(loadPrefs().locale).toBe('en-GB');
      fake.setItem('redact.prefs.v1', '{broken json');
      expect(loadPrefs().locale).toBe('en-GB');
    } finally {
      if (hadStorage) Object.defineProperty(globalThis, 'localStorage', { value: previous, configurable: true, writable: true });
      else delete (globalThis as { localStorage?: unknown }).localStorage;
    }
  });
});
