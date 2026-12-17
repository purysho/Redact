/**
 * Presentation state helpers (blueprint §06, §08).
 *
 * A session stores, per card and per activity, which masks the teacher has REDACTED (passage mode) and
 * which masks the teacher has REVEALED (all modes). Mask ids are deterministic:
 *   progressive  → "p<tokenIndex>"  (stable across seeds and levels)
 *   vocab-cloze  → "t:<termId>:<occurrence>"
 *   passage      → "w<tokenIndex>"  (every word-like token can be redacted by clicking it)
 *   reconstruction → chunks "c<chunkIndex>"
 * so resizing the window, revisiting a card or lowering the difficulty never loses state.
 */
import { targetsForCard } from './cards';
import { buildProgressiveMasks, buildTermMasks, chunkSentence, tokenizeForMasking, validateMasks, type Mask } from './mask';
import type { ActivityMode, Card, Session, Term } from './types';

export const WORK_LEVEL = 4;

export interface DifficultyInfo {
  min: number;
  max: number;
  /** Default difficulty for a new session of this mode. */
  initial: number;
  /** Higher difficulty hides more. */
  label: 'progressive' | 'hints' | 'none';
}

export function difficultyInfo(mode: ActivityMode): DifficultyInfo {
  if (mode === 'progressive') return { min: -1, max: WORK_LEVEL, initial: 0, label: 'progressive' };
  if (mode === 'vocab-cloze') return { min: 0, max: 1, initial: 0, label: 'hints' };
  return { min: 0, max: 0, initial: 0, label: 'none' };
}

export function seedForCard(sessionSeed: number, card: Card, index: number): number {
  let h = (sessionSeed ^ 0x9e3779b9) >>> 0;
  const key = `${card.id}:${index}`;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

export interface CardMasks {
  /** Every mask that can exist for the card (used for "reveal all" and status). */
  all: Mask[];
  /** Masks that are redacted at the given difficulty / redaction state (drawn as bars until revealed). */
  active: Mask[];
  /** True in passage (mark text) mode: the teacher chooses which words to redact. */
  baseRedacted: boolean;
}

/**
 * Resolve the masks that exist for a card in a given mode and difficulty.
 *  - passage: `redactedIds` are the words the teacher clicked to hide; everything else stays visible.
 *  - vocab-cloze: target terms are always redacted; difficulty 1 turns hints off.
 *  - progressive: nested masks grow as difficulty rises; -1 shows the full text.
 *  - reconstruction: the whole sentence is chunked; see `chunkInfoFor`.
 */
export function masksForCard(
  card: Card,
  terms: Term[],
  mode: ActivityMode,
  level: number,
  sessionSeed: number,
  cardIndex: number,
  redactedIds?: string[],
): CardMasks {
  const seed = seedForCard(sessionSeed, card, cardIndex);
  const progressive = buildProgressiveMasks(card.text, seed, { leading: false, trailing: false });
  switch (mode) {
    case 'passage': {
      const tokens = tokenizeForMasking(card.text);
      const all: Mask[] = tokens.map((t, i) => ({ id: `w${i}`, start: t.start, end: t.end, target: card.text.slice(t.start, t.end) }));
      const redacted = new Set(redactedIds ?? []);
      return { all, active: all.filter((m) => redacted.has(m.id)), baseRedacted: true };
    }
    case 'vocab-cloze': {
      const all = buildTermMasks(card.text, targetsForCard(card, terms));
      return { all, active: all, baseRedacted: false };
    }
    case 'progressive': {
      const clamped = Math.max(0, Math.min(WORK_LEVEL, level));
      return { all: progressive.levels[WORK_LEVEL] ?? [], active: level < 0 ? [] : progressive.levels[clamped] ?? [], baseRedacted: false };
    }
    case 'reconstruction':
    default:
      return { all: [], active: [], baseRedacted: false };
  }
}

/** Is the answer behind `mask` currently hidden from the class? A mask is hidden until revealed. */
export function isMaskHidden(mask: Mask, revealedIds: string[] | undefined): boolean {
  return !(revealedIds?.includes(mask.id) ?? false);
}

/** Masks of `active` that are currently hidden, in text order. */
export function hiddenMasks(active: Mask[], revealedIds: string[] | undefined): Mask[] {
  return active.filter((m) => isMaskHidden(m, revealedIds));
}

/** Next mask the Space key should reveal: the first hidden active mask in reading order. */
export function nextHiddenMask(active: Mask[], revealedIds: string[] | undefined): Mask | null {
  return hiddenMasks(active, revealedIds)[0] ?? null;
}

/** Chunk ids used by the reconstruction activity ("c0", "c1", …). All chunks start hidden. */
export function chunkIds(card: Card, sessionSeed: number, cardIndex: number): string[] {
  return chunkInfoFor(card, sessionSeed, cardIndex).chunks.map((c) => `c${c.index}`);
}

/** Next hidden unit for the Space key in any mode, or null when everything is visible. */
export function nextRevealTarget(mode: ActivityMode, active: Mask[], revealedIds: string[] | undefined, card: Card, sessionSeed: number, cardIndex: number): string | null {
  if (mode === 'reconstruction') {
    const info = chunkInfoFor(card, sessionSeed, cardIndex);
    const revealed = new Set(revealedIds ?? []);
    // Reveal chunks in their SHUFFLED display order, which is the order the class sees them.
    for (const idx of info.shuffled) {
      const id = `c${idx}`;
      if (!revealed.has(id)) return id;
    }
    return null;
  }
  const next = nextHiddenMask(active, revealedIds);
  return next ? next.id : null;
}

/** Add or remove one mask id in a list of revealed ids. */
export function toggleId(revealedIds: string[] | undefined, id: string): string[] {
  const current = new Set(revealedIds ?? []);
  if (current.has(id)) current.delete(id);
  else current.add(id);
  return [...current];
}

/** Reveal every mask in `ids` (R). */
export function revealAllIds(revealedIds: string[] | undefined, ids: string[]): string[] {
  const current = new Set(revealedIds ?? []);
  for (const id of ids) current.add(id);
  return [...current];
}

/** Re-hide everything (H): no mask is revealed and no passage word stays redacted. */
export function rehideAll(): { revealed: string[]; redacted: string[] } {
  return { revealed: [], redacted: [] };
}

export function chunkInfoFor(card: Card, sessionSeed: number, cardIndex: number) {
  return chunkSentence(card.text, seedForCard(sessionSeed, card, cardIndex) ^ 0x51ed270b);
}

export function emptySession(lessonId: string, mode: ActivityMode, seed: number): Session {
  return {
    schemaVersion: 1,
    lessonId,
    cardIndex: 0,
    mode,
    level: difficultyInfo(mode).initial,
    seed,
    revealedIdsByCard: {},
    redactedIdsByCard: {},
    timerEnabled: false,
    timerSeconds: 0,
    updatedAt: new Date().toISOString(),
  };
}

function cleanIdMap(input: unknown, validCardIds: Set<string>): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  if (typeof input !== 'object' || input === null) return out;
  for (const [cardId, list] of Object.entries(input as Record<string, unknown>)) {
    if (validCardIds.has(cardId) && Array.isArray(list)) out[cardId] = list.filter((x): x is string => typeof x === 'string');
  }
  return out;
}

/** Repair a loaded session against the current lesson (card list and mode may have changed). */
export function reconcileSession(session: Session, cards: Card[]): Session {
  const index = Math.max(0, Math.min(cards.length - 1, Number.isFinite(session.cardIndex) ? session.cardIndex : 0));
  const info = difficultyInfo(session.mode);
  const level = Math.max(info.min, Math.min(info.max, Number.isFinite(session.level) ? session.level : info.initial));
  const ids = new Set(cards.map((c) => c.id));
  const revealed = cleanIdMap(session.revealedIdsByCard, ids);
  const redacted = cleanIdMap(session.redactedIdsByCard, ids);
  // Revealed ids that are no longer valid masks for the card are harmless; keep only string ids.
  return {
    ...session,
    cardIndex: index,
    level,
    revealedIdsByCard: revealed,
    redactedIdsByCard: redacted,
    timerSeconds: Math.max(0, Math.min(3600, Number.isFinite(session.timerSeconds) ? session.timerSeconds : 0)),
  };
}

export { validateMasks };
