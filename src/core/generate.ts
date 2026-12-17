/**
 * Deterministic local sentence generation (blueprint §05).
 *
 * Honest by design: only terms the local lexicon knows, or terms the teacher has explicitly tagged, are
 * turned into sentences. Everything else is reported in `unknown` so the UI can ask for a tag or an edit.
 */
import {
  ADJECTIVE_FRAMES,
  ADVERBS_BY_RANK,
  GENERIC_NOUN_FRAMES,
  GENERIC_VERB_FRAMES,
  LEVEL_RANK,
  MIXED_TENSES,
  PHRASE_PERSON,
  SUBJECT_PEOPLE,
  nounFramesFor,
  tenseFramesFor,
  type Frame,
} from './frames';
import { verbForms, type VerbForms } from './inflect';
import { lexiconSize, lookupLexicon, lookupPhrase, lookupVerb, objectArticle, pluralOfText, type LexEntry } from './lexicon';
import { mulberry32 } from './mask';
import { containsCjk, findOccurrences } from './segment';
import type { LearnerLevel, LessonSettings, PartOfSpeech, TenseKey } from './types';

export interface GenTerm {
  id: string;
  display: string;
  meaning?: string;
  partOfSpeech?: PartOfSpeech;
  language?: string;
}

export interface GeneratedSentence {
  termId: string;
  sentence: string;
  surface: string;
  targetStart: number;
  targetEnd: number;
  hint?: string;
  translation?: string;
  /** True when the sentence relies on a teacher tag rather than a known lexicon entry. */
  needsReview?: boolean;
}

export type UnknownReason = 'not-english' | 'unknown' | 'needs-pos' | 'generation-failed';

export interface UnknownTerm {
  termId: string;
  display: string;
  reason: UnknownReason;
}

export interface GenerateResult {
  sentences: GeneratedSentence[];
  unknown: UnknownTerm[];
}

/** A safe, definite object phrase for each lexicon verb (the phrase follows the verb in a frame). */
export const VERB_OBJECTS: Record<string, string> = {
  help: 'the new student',
  visit: 'the museum',
  carry: 'the heavy box',
  open: 'the window',
  close: 'the door',
  clean: 'the classroom',
  cook: 'dinner for the family',
  bake: 'a cake for the class',
  draw: 'a picture of the school',
  paint: 'the wall',
  read: 'a story before bed',
  write: 'a letter to a friend',
  listen: 'to the teacher carefully',
  watch: 'the birds in the garden',
  build: 'a small bridge',
  fix: 'the broken chair',
  repair: 'the old bicycle',
  find: 'the missing key',
  lose: 'a glove in the playground',
  buy: 'fresh fruit at the market',
  sell: 'vegetables at the market',
  bring: 'a book to school',
  take: 'a photo of the class',
  give: 'the books back to the class',
  make: 'a model plane',
  catch: 'the ball with one hand',
  throw: 'the ball to a friend',
  kick: 'the ball into the net',
  climb: 'the hill near the village',
  jump: 'over the small wall',
  walk: 'to school with a friend',
  run: 'around the playground',
  swim: 'in the school pool',
  ride: 'a bike to the park',
  drive: 'to work every morning',
  fly: 'a kite in the park',
  travel: 'to the mountains',
  explore: 'the forest near the river',
  discover: 'a new path in the woods',
  learn: 'new words in every lesson',
  teach: 'the younger children',
  study: 'English at school',
  practise: 'the piano in the music room',
  practice: 'the piano in the music room',
  explain: 'the new words clearly',
  answer: 'the teacher’s questions',
  ask: 'the teacher for help',
  call: 'a friend on the phone',
  invite: 'the whole class to the party',
  protect: 'the small animals in the forest',
  rescue: 'a cat from the tree',
  save: 'some money every week',
  collect: 'shells on the beach',
  plant: 'new trees in the garden',
  grow: 'tomatoes in the back garden',
  water: 'the flowers before breakfast',
  feed: 'the rabbits in the garden',
  wash: 'the dishes after dinner',
  cut: 'the bread into small pieces',
  mix: 'the eggs and the flour',
  pour: 'some milk into a glass',
  taste: 'the soup carefully',
  smell: 'the fresh flowers',
  touch: 'the soft blanket',
  hear: 'the birds in the morning',
  see: 'the mountains from the window',
  think: 'about the next lesson',
  remember: 'the new words easily',
  forget: 'the keys on the table',
  choose: 'a book from the library',
  decide: 'where to go at the weekend',
  plan: 'a trip for the class',
  try: 'new recipes at home',
  finish: 'the work before dinner',
  start: 'the day with a short walk',
  begin: 'the morning with a cup of tea',
  stop: 'for a short rest',
  wait: 'for the bus at the corner',
  hurry: 'to the station',
  smile: 'at the children in the park',
  laugh: 'at the funny story',
  cry: 'with joy when the team wins',
  shout: 'with excitement at the match',
  whisper: 'the answer to a friend',
  talk: 'to the children about safety',
  speak: 'English at work',
  say: 'hello to everyone',
  tell: 'stories to the class',
  sing: 'songs with the children',
  dance: 'with friends at the festival',
  play: 'football with the children after school',
  win: 'a prize every year',
  fight: 'bravely for the team',
  share: 'lunch with a friend',
  send: 'a message to a friend',
  show: 'a photo to a friend',
  hide: 'behind the tall tree',
  lock: 'the gate carefully',
  push: 'the heavy box into the corner',
  pull: 'the rope hard',
  lift: 'the box with both hands',
  drop: 'a coin into the box',
  turn: 'the page carefully',
  move: 'the chairs into a circle',
  stay: 'at home with family',
  live: 'in a small house near the park',
  sleep: 'for eight hours',
  wake: 'up early',
  eat: 'a healthy breakfast',
  drink: 'a glass of water',
  sit: 'next to the window',
  stand: 'at the front of the room',
  meet: 'new friends at the club',
  follow: 'the rules in the laboratory',
  lead: 'the way to the station',
  join: 'a club at school',
  leave: 'home at eight o’clock',
  arrive: 'at school before nine',
  return: 'the books to the library',
  cross: 'the road carefully',
  pass: 'the salt to a friend',
  reach: 'the top of the hill',
  hold: 'the door open for a friend',
  keep: 'the classroom tidy',
  break: 'the chocolate into two pieces',
  fall: 'off the bike in the park',
  rise: 'early on school days',
  shine: 'brightly in the sky',
  blow: 'out the candles on the cake',
  freeze: 'some water for the experiment',
  melt: 'the butter in the pan',
  float: 'on the water',
  sink: 'to the bottom of the glass',
  spread: 'the jam on the bread',
  bounce: 'the ball against the wall',
  clap: 'at the end of the song',
  brush: 'the crumbs off the table',
  count: 'the stars in the sky',
  measure: 'the length of the table',
  compare: 'the two pictures carefully',
  describe: 'the scene in detail',
  imagine: 'a world without cars',
  create: 'a poster for the class',
  design: 'a small garden',
  improve: 'the old playground',
  repeat: 'the new words after the teacher',
  check: 'the answers twice',
  guess: 'the meaning from the picture',
  solve: 'the puzzle in five minutes',
  perform: 'a play at the festival',
  celebrate: 'the festival with friends',
  prepare: 'a simple meal',
  include: 'everyone in the game',
  belong: 'to the school library',
  believe: 'in teamwork',
  hope: 'for a sunny day',
  wish: 'for a happy holiday',
  enjoy: 'the walk by the river',
  hate: 'waiting in long queues',
  love: 'reading stories at bedtime',
  like: 'fresh bread for breakfast',
};

type SlotValues = Record<string, string>;

function titleCaseFirst(text: string): string {
  if (!text) return text;
  return text[0].toLowerCase() === text[0] ? text[0].toUpperCase() + text.slice(1) : text;
}

function lowerFirst(text: string): string {
  if (!text) return text;
  // Keep proper names intact ("The doctor" → "the doctor" is wanted mid-sentence; "London" is never a subject pool item).
  return text[0].toUpperCase() + text.slice(1) === text ? text[0].toLowerCase() + text.slice(1) : text;
}

function fillFrame(template: string, values: SlotValues): string {
  const filled = template.replace(/\{([A-Za-z_]+)\}/g, (whole, key: string) => (key in values ? values[key] : whole));
  return filled.replace(/\s+/g, ' ').replace(/\s+([.,!?;:])/g, '$1').trim();
}

function capAdv(adverb: string): string {
  return adverb.charAt(0).toUpperCase() + adverb.slice(1);
}

function pick<T>(items: T[], rng: () => number): T {
  return items[Math.min(items.length - 1, Math.floor(rng() * items.length))];
}

/** Frames appropriate at `rank`, preferring the most recently unlocked band; never empty. */
export function framesForRank(frames: Frame[], rank: number): Frame[] {
  const usable = frames.filter((f) => f.min <= rank);
  if (usable.length === 0) {
    const lowest = Math.min(...frames.map((f) => f.min));
    return frames.filter((f) => f.min === lowest);
  }
  const nearest = usable.filter((f) => f.min >= rank - 1);
  return nearest.length > 0 ? nearest : usable;
}

export function levelRank(level: LearnerLevel): number {
  return LEVEL_RANK[level];
}

function hintFields(term: GenTerm): { hint?: string; translation?: string } {
  const meaning = term.meaning?.trim();
  if (!meaning) return {};
  return containsCjk(meaning) ? { hint: meaning, translation: meaning } : { hint: meaning };
}

/** Build the slot values for a noun phrase from a lexicon entry or teacher tags. */
function nounSlots(term: GenTerm, entry: LexEntry | null): SlotValues {
  const display = term.display.trim();
  const uncount = entry?.uncount ?? (term.partOfSpeech === 'abstract' && !entry);
  const proper = entry?.proper ?? false;
  const isPluralOnly = entry?.pluralOnly ?? false;
  const article = entry?.proper || uncount || isPluralOnly ? '' : /^[aeiou]/i.test(display.split(/\s+/)[0]) ? 'an ' : 'a ';
  const aN = proper || isPluralOnly ? display : article + display;
  // "the water", "the bread" (food) — but abstract uncount nouns stay bare: "Courage is important."
  const the = proper || isPluralOnly ? display : uncount ? (entry?.pos === 'food' ? 'the ' : '') + display : 'the ' + display;
  const plural = pluralOfText(display);
  const objArt = proper || isPluralOnly ? '' : objectArticle(entry, display);
  return {
    N: titleCaseFirst(display),
    n: display,
    aN,
    A_N: titleCaseFirst(aN),
    theN: titleCaseFirst(the),
    the: the,
    pl: plural,
    Pl: titleCaseFirst(plural),
    obj: proper || isPluralOnly ? display : objArt + display,
  };
}

function chooseVerbTense(settings: LessonSettings, rank: number, rng: () => number): TenseKey {
  if (settings.tense !== 'mixed') return settings.tense;
  const options = MIXED_TENSES.filter((m) => m.min <= rank).map((m) => m.tense);
  return options.length > 0 ? pick(options, rng) : 'present-simple';
}

function verbSlots(base: string, forms: VerbForms, rank: number, rng: () => number): SlotValues {
  const subject = pick(SUBJECT_PEOPLE, rng);
  const adverbs = ADVERBS_BY_RANK[Math.min(ADVERBS_BY_RANK.length - 1, rank)];
  const adverb = pick(adverbs, rng);
  const obj = VERB_OBJECTS[base] ?? 'it';
  return {
    SUBJ: subject,
    SUBJ_CAP: subject,
    SUBJ_L: lowerFirst(subject),
    S: forms.third,
    B: base,
    PAST: forms.past,
    PP: forms.pp,
    ING: forms.ing,
    BE: 'is',
    WAS: 'was',
    OBJ: obj,
    ADV: adverb,
    ADV_CAP: capAdv(adverb),
  };
}

function matchFirst(sentence: string, surfaces: string[]): { start: number; end: number } | null {
  for (const surface of surfaces) {
    if (!surface || !surface.trim()) continue;
    const occ = findOccurrences(sentence, surface, { wholeWord: !containsCjk(surface) });
    if (occ.length > 0) return { start: occ[0].start, end: occ[0].end };
  }
  return null;
}

interface BuiltSentence {
  sentence: string;
  /** Surface forms to look for in the sentence, most specific first (e.g. "rescued" before "rescue"). */
  surfaces: string[];
  needsReview?: boolean;
}

interface TermPlan {
  kind: 'noun' | 'verb' | 'phrase' | 'adjective' | 'generic-noun' | 'generic-verb' | 'generic-adjective' | 'unknown';
  entry: LexEntry | null;
  pos?: PartOfSpeech;
  phrase?: NonNullable<ReturnType<typeof lookupPhrase>>;
  verb?: NonNullable<ReturnType<typeof lookupVerb>>;
}

/** Decide how (and whether) a term can be contextualised with local resources. */
export function planTerm(term: GenTerm): { plan: TermPlan; reason?: UnknownReason } {
  const display = term.display.trim();
  if (!display) return { plan: { kind: 'unknown', entry: null }, reason: 'unknown' };
  if (containsCjk(display)) return { plan: { kind: 'unknown', entry: null }, reason: 'not-english' };

  const tagged = term.partOfSpeech;
  const entry = lookupLexicon(display);
  if (entry && (!tagged || tagged === entry.pos)) {
    if (entry.pos === 'verb') return { plan: { kind: 'verb', entry, verb: lookupVerb(display)! } };
    if (entry.pos === 'phrase') return { plan: { kind: 'phrase', entry, phrase: lookupPhrase(display)! } };
    if (entry.pos === 'adjective') return { plan: { kind: 'adjective', entry } };
    return { plan: { kind: 'noun', entry } };
  }

  if (tagged) {
    if (tagged === 'verb') {
      const v = lookupVerb(display);
      if (v) return { plan: { kind: 'verb', entry: v.entry, verb: v } };
      // Regular verb supplied by the teacher: inflect by rule.
      return { plan: { kind: 'generic-verb', entry: null } };
    }
    if (tagged === 'phrase') {
      const p = lookupPhrase(display);
      return p ? { plan: { kind: 'phrase', entry: p.entry, phrase: p } } : { plan: { kind: 'unknown', entry: null }, reason: 'unknown' };
    }
    if (tagged === 'adjective') return { plan: { kind: 'generic-adjective', entry: null } };
    // Noun tags (person, thing, animal, place, food, event, abstract): only the local lexicon carries
    // collocation knowledge, so a tagged word outside it uses cautious generic frames ("Check phrasing").
    return { plan: { kind: 'generic-noun', entry: null, pos: tagged } };
  }

  // No tag: a known inflected verb or phrase can still be handled.
  const v = lookupVerb(display);
  if (v) return { plan: { kind: 'verb', entry: v.entry, verb: v } };
  const p = lookupPhrase(display);
  if (p) return { plan: { kind: 'phrase', entry: p.entry, phrase: p } };
  return { plan: { kind: 'unknown', entry: null }, reason: 'needs-pos' };
}

/** Inflected verb forms in the order they should be searched for inside a generated sentence. */
function verbSurfaces(forms: VerbForms, base: string): string[] {
  const list = [forms.ing, forms.pp, forms.past, forms.third, base].filter(Boolean);
  return [...new Set(list)];
}

function sentenceForPlan(term: GenTerm, plan: TermPlan, settings: LessonSettings, rank: number, rng: () => number): BuiltSentence | null {
  const display = term.display.trim();

  if (plan.kind === 'noun' || plan.kind === 'generic-noun') {
    const entry = plan.kind === 'noun' ? plan.entry : null;
    const frames = plan.kind === 'noun' && entry ? framesForRank(nounFramesFor(entry.pos), rank) : framesForRank(GENERIC_NOUN_FRAMES, rank);
    const frame = pick(frames, rng);
    const slots = nounSlots({ ...term, partOfSpeech: plan.pos ?? entry?.pos }, entry);
    return { sentence: fillFrame(frame.t, slots), surfaces: [display], needsReview: plan.kind === 'generic-noun' };
  }

  if (plan.kind === 'adjective' || plan.kind === 'generic-adjective') {
    const frame = pick(framesForRank(ADJECTIVE_FRAMES, rank), rng);
    const slots: SlotValues = { adj: display, Adj: titleCaseFirst(display) };
    return { sentence: fillFrame(frame.t, slots), surfaces: [display], needsReview: plan.kind === 'generic-adjective' };
  }

  if (plan.kind === 'verb') {
    const v = plan.verb!;
    const forms = { ...verbForms(v.base), ...(v.entry.verb ?? {}) } as VerbForms;
    const tense = chooseVerbTense(settings, rank, rng);
    let frames = framesForRank(tenseFramesFor(tense), rank);
    if (frames.length === 0) frames = tenseFramesFor('present-simple');
    const frame = pick(frames, rng);
    const slots = verbSlots(v.base, forms, rank, rng);
    // If the teacher wrote an inflected form ("was running"), prefer that exact surface when the sentence has it.
    const surfaces = verbSurfaces(forms, v.base);
    if (v.surface !== v.base) surfaces.unshift(v.surface);
    return { sentence: fillFrame(frame.t, slots), surfaces };
  }

  if (plan.kind === 'generic-verb') {
    // A teacher-tagged verb outside the lexicon: regular inflection, no invented object phrase.
    const base = display.toLowerCase();
    const forms = verbForms(base);
    const frame = pick(framesForRank(GENERIC_VERB_FRAMES, rank), rng);
    const subject = pick(SUBJECT_PEOPLE, rng);
    const slots: SlotValues = {
      SUBJ: subject,
      SUBJ_L: lowerFirst(subject),
      S: forms.third,
      B: base,
      PAST: forms.past,
      PP: forms.pp,
      ING: forms.ing,
      BE: 'is',
      WAS: 'was',
    };
    return { sentence: fillFrame(frame.t, slots), surfaces: verbSurfaces(forms, base), needsReview: true };
  }

  if (plan.kind === 'phrase') {
    const phrase = plan.phrase!;
    const frames = phrase.entry.frames ?? [];
    if (frames.length === 0) return null;
    const forms = verbForms(phrase.base);
    const withParticle = (verb: string) => `${verb} ${phrase.particle}`;
    const slots: SlotValues = {
      PERSON: pick(PHRASE_PERSON, rng),
      S: withParticle(forms.third),
      PAST: withParticle(forms.past),
      B: withParticle(phrase.base),
      ING: withParticle(forms.ing),
    };
    const frame = phrasesRanked(frames, rank, rng);
    const surfaces = [
      `${forms.past} ${phrase.particle}`,
      `${forms.third} ${phrase.particle}`,
      `${forms.ing} ${phrase.particle}`,
      `${phrase.base} ${phrase.particle}`,
      display,
    ];
    return { sentence: fillFrame(frame, slots), surfaces };
  }

  return null;
}

/** Phrase entries carry plain template strings; order them by rough complexity (length) for the level. */
function phrasesRanked(frames: string[], rank: number, rng: () => number): string {
  // Prefer the simplest frames at low levels and allow the full set from A2 upward.
  const ordered = [...frames].sort((a, b) => scoreFrame(a) - scoreFrame(b));
  const pool = rank <= 0 ? ordered.slice(0, 1) : rank === 1 ? ordered.slice(0, Math.min(3, ordered.length)) : ordered;
  return pick(pool, rng);
}

function scoreFrame(frame: string): number {
  return frame.replace(/\{[A-Za-z_]+\}/g, 'word').split(/\s+/).length;
}

/**
 * Generate one sentence per term with the local engine. Deterministic for a given seed.
 * Unknown terms are returned separately; they never produce filler sentences.
 */
export function generateLocal(terms: GenTerm[], settings: LessonSettings, seed: number): GenerateResult {
  const rng = mulberry32(seed >>> 0);
  const rank = levelRank(settings.level);
  const sentences: GeneratedSentence[] = [];
  const unknown: UnknownTerm[] = [];

  for (const term of terms) {
    const { plan, reason } = planTerm(term);
    if (plan.kind === 'unknown') {
      unknown.push({ termId: term.id, display: term.display, reason: reason ?? 'unknown' });
      continue;
    }
    let built: BuiltSentence | null = null;
    try {
      built = sentenceForPlan(term, plan, settings, rank, rng);
    } catch {
      built = null;
    }
    if (!built) {
      unknown.push({ termId: term.id, display: term.display, reason: 'generation-failed' });
      continue;
    }
    const span = matchFirst(built.sentence, built.surfaces);
    if (!span) {
      unknown.push({ termId: term.id, display: term.display, reason: 'generation-failed' });
      continue;
    }
    const { hint, translation } = hintFields(term);
    sentences.push({
      termId: term.id,
      sentence: built.sentence,
      surface: built.sentence.slice(span.start, span.end),
      targetStart: span.start,
      targetEnd: span.end,
      hint,
      translation,
      needsReview: built.needsReview,
    });
  }
  return { sentences, unknown };
}

/** Local explanation shown when a term cannot be contextualised offline. */
export function localSupportSummary(): { lexicon: number } {
  return { lexicon: lexiconSize() };
}
