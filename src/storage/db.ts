/**
 * Local persistence (blueprint §09): lessons and presentation sessions live in IndexedDB; preferences live
 * in localStorage. If IndexedDB is unavailable (private mode, blocked storage, tests) the store falls back
 * to localStorage, then to memory, and reports which mode is active so the UI can warn honestly.
 */
import type { Lesson, Session } from '../core/types';

export type StorageMode = 'indexeddb' | 'local' | 'memory';

const DB_NAME = 'redact';
const DB_VERSION = 1;
const LESSONS = 'lessons';
const SESSIONS = 'sessions';
const LS_PREFIX = 'redact.store.v1.';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key(index: number): string | null;
  readonly length: number;
}

function memoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
    setItem: (k, v) => void map.set(k, String(v)),
    removeItem: (k) => void map.delete(k),
    key: (i) => Array.from(map.keys())[i] ?? null,
    get length() {
      return map.size;
    },
  };
}

function defaultLocal(): StorageLike {
  try {
    if (typeof localStorage !== 'undefined') {
      const probe = 'redact.probe';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return localStorage;
    }
  } catch {
    /* blocked */
  }
  return memoryStorage();
}

function idbFactory(): IDBFactory | null {
  try {
    if (typeof indexedDB !== 'undefined' && indexedDB) return indexedDB;
  } catch {
    /* blocked */
  }
  return null;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class StorageError extends Error {
  readonly code: 'unavailable' | 'quota' | 'failed';
  constructor(code: StorageError['code'], message: string) {
    super(message);
    this.name = 'StorageError';
    this.code = code;
  }
}

export interface StoreOptions {
  /** Test hook: `null` forces the fallback store (no IndexedDB). */
  factory?: IDBFactory | null;
  /** Test hook: replace the localStorage-like fallback. */
  local?: StorageLike;
}

export class LessonStore {
  private db: IDBDatabase | null = null;
  private fallback: StorageLike;
  private opening: Promise<void> | null = null;
  private readonly factoryOverride: IDBFactory | null | undefined;
  mode: StorageMode = 'indexeddb';

  constructor(options: StoreOptions = {}) {
    this.factoryOverride = options.factory;
    this.fallback = options.local ?? defaultLocal();
  }

  /** Open IndexedDB. Never throws: on failure the store degrades to localStorage or memory. */
  async init(): Promise<StorageMode> {
    if (!this.opening) {
      this.opening = this.open().catch(() => {
        this.db = null;
        this.mode = this.probeLocal() ? 'local' : 'memory';
      });
    }
    await this.opening;
    return this.mode;
  }

  private probeLocal(): boolean {
    try {
      const key = LS_PREFIX + 'probe';
      this.fallback.setItem(key, '1');
      this.fallback.removeItem(key);
      return true;
    } catch {
      this.fallback = memoryStorage();
      return false;
    }
  }

  private open(): Promise<void> {
    const factory = this.factoryOverride === undefined ? idbFactory() : this.factoryOverride;
    if (!factory) return Promise.reject(new Error('no indexedDB'));
    return new Promise<void>((resolve, reject) => {
      let req: IDBOpenDBRequest;
      try {
        req = factory.open(DB_NAME, DB_VERSION);
      } catch (err) {
        reject(err);
        return;
      }
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(LESSONS)) db.createObjectStore(LESSONS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'lessonId' });
      };
      req.onsuccess = () => {
        this.db = req.result;
        this.mode = 'indexeddb';
        this.db.onversionchange = () => {
          this.db?.close();
          this.db = null;
        };
        resolve();
      };
      req.onerror = () => reject(req.error ?? new Error('cannot open IndexedDB'));
      req.onblocked = () => reject(new Error('IndexedDB blocked'));
    });
  }

  private lsKey(store: string, key?: string): string {
    return key === undefined ? LS_PREFIX + store : LS_PREFIX + store + '.' + key;
  }

  // ── lessons ────────────────────────────────────────────────────────────────

  async listLessons(): Promise<Lesson[]> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(LESSONS, 'readonly');
        const all = await request(tx.objectStore(LESSONS).getAll() as IDBRequest<Lesson[]>);
        return all.filter(isLessonLike);
      } catch {
        /* fall through to the fallback store */
      }
    }
    const out: Lesson[] = [];
    for (let i = 0; i < this.fallback.length; i++) {
      const key = this.fallback.key(i);
      if (!key || !key.startsWith(this.lsKey(LESSONS) + '.')) continue;
      try {
        const parsed: unknown = JSON.parse(this.fallback.getItem(key) ?? 'null');
        if (isLessonLike(parsed)) out.push(parsed);
      } catch {
        /* skip corrupt entries */
      }
    }
    return out;
  }

  async getLesson(id: string): Promise<Lesson | null> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(LESSONS, 'readonly');
        const found = await request(tx.objectStore(LESSONS).get(id) as IDBRequest<Lesson | undefined>);
        return found && isLessonLike(found) ? found : null;
      } catch {
        /* fall through */
      }
    }
    const raw = this.fallback.getItem(this.lsKey(LESSONS, id));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isLessonLike(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async putLesson(lesson: Lesson): Promise<void> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(LESSONS, 'readwrite');
        tx.objectStore(LESSONS).put(lesson);
        await done(tx);
        return;
      } catch (err) {
        if (isQuotaError(err) || this.mode === 'indexeddb') throw wrapWriteError(err);
      }
    }
    try {
      this.fallback.setItem(this.lsKey(LESSONS, lesson.id), JSON.stringify(lesson));
    } catch (err) {
      throw wrapWriteError(err);
    }
  }

  async deleteLesson(id: string): Promise<void> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction([LESSONS, SESSIONS], 'readwrite');
        tx.objectStore(LESSONS).delete(id);
        tx.objectStore(SESSIONS).delete(id);
        await done(tx);
      } catch {
        /* fall through: also remove fallback copies */
      }
    }
    this.fallback.removeItem(this.lsKey(LESSONS, id));
    this.fallback.removeItem(this.lsKey(SESSIONS, id));
  }

  async clearLessons(): Promise<void> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction([LESSONS, SESSIONS], 'readwrite');
        tx.objectStore(LESSONS).clear();
        tx.objectStore(SESSIONS).clear();
        await done(tx);
      } catch {
        /* ignore */
      }
    }
    const toRemove: string[] = [];
    for (let i = 0; i < this.fallback.length; i++) {
      const key = this.fallback.key(i);
      if (key && key.startsWith(LS_PREFIX)) toRemove.push(key);
    }
    for (const key of toRemove) this.fallback.removeItem(key);
  }

  // ── sessions ───────────────────────────────────────────────────────────────

  async getSession(lessonId: string): Promise<Session | null> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(SESSIONS, 'readonly');
        const found = await request(tx.objectStore(SESSIONS).get(lessonId) as IDBRequest<Session | undefined>);
        if (found && isSessionLike(found)) return found;
      } catch {
        /* fall through */
      }
    }
    const raw = this.fallback.getItem(this.lsKey(SESSIONS, lessonId));
    if (!raw) return null;
    try {
      const parsed: unknown = JSON.parse(raw);
      return isSessionLike(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }

  async putSession(session: Session): Promise<void> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(SESSIONS, 'readwrite');
        tx.objectStore(SESSIONS).put(session);
        await done(tx);
        return;
      } catch (err) {
        if (this.mode === 'indexeddb') throw wrapWriteError(err);
      }
    }
    try {
      this.fallback.setItem(this.lsKey(SESSIONS, session.lessonId), JSON.stringify(session));
    } catch (err) {
      throw wrapWriteError(err);
    }
  }

  async deleteSession(lessonId: string): Promise<void> {
    await this.init();
    if (this.db) {
      try {
        const tx = this.db.transaction(SESSIONS, 'readwrite');
        tx.objectStore(SESSIONS).delete(lessonId);
        await done(tx);
      } catch {
        /* ignore */
      }
    }
    this.fallback.removeItem(this.lsKey(SESSIONS, lessonId));
  }
}

function isLessonLike(value: unknown): value is Lesson {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.id === 'string' && typeof v.title === 'string' && Array.isArray(v.terms) && Array.isArray(v.cards) && v.schemaVersion === 1;
}

function isSessionLike(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.lessonId === 'string' && typeof v.cardIndex === 'number' && typeof v.mode === 'string' && typeof v.seed === 'number';
}

function isQuotaError(err: unknown): boolean {
  const name = (err as { name?: string } | null)?.name ?? '';
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

function wrapWriteError(err: unknown): StorageError {
  if (isQuotaError(err)) return new StorageError('quota', 'Storage is full');
  return new StorageError('failed', err instanceof Error ? err.message : 'Could not save');
}

/** One shared store for the app; tests construct their own. */
export const store = new LessonStore();
