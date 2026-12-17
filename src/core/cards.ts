/**
 * Card construction and span maintenance. A card's text is always the immutable original; spans are
 * validated against it (grapheme-aligned, in bounds, non-overlapping, surface matches the slice).
 */
import { newId } from './ids';
import { isGraphemeBoundary, findOccurrences, snapRange } from './segment';
import type { Card, CardProvenance, TargetSpan, Term } from './types';

export interface SpanInput {
  start: number;
  end: number;
  termId?: string;
  hint?: string;
  translation?: string;
}

export function makeSpan(text: string, input: SpanInput): TargetSpan | null {
  const snapped = snapRange(text, input.start, input.end);
  if (snapped.end <= snapped.start) return null;
  if (!isGraphemeBoundary(text, snapped.start) || !isGraphemeBoundary(text, snapped.end)) return null;
  const surface = text.slice(snapped.start, snapped.end);
  if (!surface.trim()) return null;
  return {
    id: newId('span'),
    start: snapped.start,
    end: snapped.end,
    surface,
    termId: input.termId,
    hint: input.hint,
    translation: input.translation,
  };
}

export function makeCard(text: string, spans: SpanInput[], opts: { termId?: string; hint?: string; translation?: string; provenance: CardProvenance; needsReview?: boolean } ): Card {
  const valid: TargetSpan[] = [];
  for (const s of [...spans].sort((a, b) => a.start - b.start)) {
    if (valid.some((v) => s.start < v.end && s.end > v.start)) continue;
    const span = makeSpan(text, s);
    if (span) valid.push(span);
  }
  const card: Card = {
    id: newId('card'),
    text,
    targetSpans: valid,
    termId: opts.termId ?? valid[0]?.termId,
    hint: opts.hint,
    translation: opts.translation,
    provenance: opts.provenance,
    approved: false,
  };
  if (opts.needsReview) card.needsReview = true;
  return card;
}

/** Find the target phrase inside (possibly edited) card text. Prefers the longest matching candidate. */
export function locateTarget(text: string, candidates: string[]): { start: number; end: number; surface: string } | null {
  const ordered = [...candidates].map((c) => c.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
  for (const candidate of ordered) {
    const occ = findOccurrences(text, candidate);
    if (occ.length > 0) return { ...occ[0], surface: text.slice(occ[0].start, occ[0].end) };
  }
  return null;
}

/** Rebuild a card's spans after its text or linked term changed. Keeps the manually chosen term when possible. */
export function relinkCard(card: Card, terms: Term[]): Card {
  const linked = terms.find((t) => t.id === card.termId || card.targetSpans.some((s) => s.termId === t.id));
  const candidates = linked ? [linked.display] : card.targetSpans.map((s) => s.surface);
  const found = locateTarget(card.text, candidates) ?? (linked ? locateTarget(card.text, [linked.display]) : null);
  const spans: SpanInput[] = found
    ? [{ start: found.start, end: found.end, termId: linked?.id, hint: linked?.meaning, translation: linked?.meaning, }]
    : [];
  const rebuilt: Card = { ...card, termId: linked?.id ?? card.termId, hint: linked?.meaning ?? card.hint, translation: linked?.meaning ?? card.translation };
  const checked = makeCard(card.text, spans, { termId: rebuilt.termId, hint: rebuilt.hint, translation: rebuilt.translation, provenance: card.provenance });
  // Preserve identity and approval when the span was only nudged.
  return { ...rebuilt, id: card.id, targetSpans: checked.targetSpans, approved: card.approved && checked.targetSpans.length > 0 };
}

/** Terms that should be masked by vocabulary cloze for a card. */
export function targetsForCard(card: Card, terms: Term[]): { termId: string; term: string }[] {
  const out: { termId: string; term: string }[] = [];
  const seen = new Set<string>();
  const push = (termId: string, term: string) => {
    const key = termId + '|' + term.toLowerCase();
    if (seen.has(key) || !term.trim()) return;
    seen.add(key);
    out.push({ termId, term });
  };
  if (card.termId) {
    const t = terms.find((x) => x.id === card.termId);
    if (t) push(t.id, t.display);
  }
  for (const span of card.targetSpans) {
    const t = terms.find((x) => x.id === span.termId);
    push(span.termId ?? `s:${span.id}`, t?.display ?? span.surface);
  }
  return out;
}

/** Trigger terms for redaction in "mark text" presentation mode. */
export function triggerTermsForCard(card: Card, terms: Term[]): { termId: string; term: string }[] {
  const out = targetsForCard(card, terms);
  return out.filter((t) => t.term.length >= 3);
}
