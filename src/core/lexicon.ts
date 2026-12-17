/**
 * Local lexicon backing the honest offline sentence path (blueprint §05).
 *
 * Only words listed here (or recognised as inflected forms of listed verbs) can be contextualised locally.
 * Unknown or ambiguous words are explicitly flagged for teacher tagging or a manual sentence edit — the
 * engine never pretends an arbitrary word can be naturalised offline.
 */
import { IRREGULAR_VERBS, pluralNoun, toBaseForm, verbForms, type VerbForms } from './inflect';
import type { PartOfSpeech } from './types';

export interface LexEntry {
  word: string;
  pos: PartOfSpeech;
  /** Uncount nouns take no "a/an" and are not subjects of count frames. */
  uncount?: boolean;
  /** Proper nouns are used without an article. */
  proper?: boolean;
  /** Used only in the plural (e.g. clothes, scissors). */
  pluralOnly?: boolean;
  /** Irregular plural, when not covered by the default rules. */
  plural?: string;
  /** Irregular verb forms overriding the shared table. */
  verb?: Partial<VerbForms>;
  /** Entry-specific frames (used for phrasal phrases where generic frames do not fit). */
  frames?: string[];
}

type Row = [word: string, pos: PartOfSpeech, extra?: Partial<LexEntry>];

const ROWS: Row[] = [
  // ── people ────────────────────────────────────────────────────────────────
  ['firefighter', 'person'], ['teacher', 'person'], ['student', 'person'], ['doctor', 'person'],
  ['nurse', 'person'], ['farmer', 'person'], ['driver', 'person'], ['chef', 'person'],
  ['scientist', 'person'], ['artist', 'person'], ['engineer', 'person'], ['librarian', 'person'],
  ['dentist', 'person'], ['pilot', 'person'], ['vet', 'person'], ['police officer', 'person', { plural: 'police officers' }],
  ['footballer', 'person'], ['swimmer', 'person'], ['singer', 'person'], ['dancer', 'person'],
  ['writer', 'person'], ['visitor', 'person'], ['neighbour', 'person'], ['neighbor', 'person'],
  ['friend', 'person'], ['child', 'person', { plural: 'children' }], ['man', 'person', { plural: 'men' }],
  ['woman', 'person', { plural: 'women' }], ['person', 'person', { plural: 'people' }], ['baby', 'person'],
  ['boy', 'person'], ['girl', 'person'], ['athlete', 'person'], ['coach', 'person'],
  ['mechanic', 'person'], ['baker', 'person'], ['gardener', 'person'], ['tourist', 'person'],
  ['inventor', 'person'], ['explorer', 'person'], ['volunteer', 'person'], ['cousin', 'person'],
  ['parent', 'person'], ['brother', 'person'], ['sister', 'person'], ['hero', 'person'],
  ['runner', 'person'], ['player', 'person'], ['musician', 'person'], ['actor', 'person'],
  // ── things ────────────────────────────────────────────────────────────────
  ['ambulance', 'thing'], ['bus', 'thing', { plural: 'buses' }], ['bicycle', 'thing'], ['book', 'thing'],
  ['notebook', 'thing'], ['pencil', 'thing'], ['computer', 'thing'], ['tablet', 'thing'],
  ['phone', 'thing'], ['camera', 'thing'], ['umbrella', 'thing'], ['torch', 'thing'],
  ['map', 'thing'], ['ticket', 'thing'], ['key', 'thing'], ['bag', 'thing'], ['bottle', 'thing'],
  ['clock', 'thing'], ['ladder', 'thing'], ['bucket', 'thing'], ['hammer', 'thing'], ['brush', 'thing'],
  ['blanket', 'thing'], ['candle', 'thing'], ['basket', 'thing'], ['kite', 'thing'], ['robot', 'thing'],
  ['rocket', 'thing'], ['telescope', 'thing'], ['microscope', 'thing'], ['dictionary', 'thing'],
  ['calculator', 'thing'], ['textbook', 'thing'], ['whiteboard', 'thing'], ['backpack', 'thing'],
  ['lunchbox', 'thing'], ['compass', 'thing', { plural: 'compasses' }], ['helmet', 'thing'], ['raincoat', 'thing'],
  ['scarf', 'thing', { plural: 'scarves' }], ['wallet', 'thing'], ['chair', 'thing'], ['table', 'thing'],
  ['window', 'thing'], ['mirror', 'thing'], ['bridge', 'thing'], ['road', 'thing'], ['letter', 'thing'],
  ['parcel', 'thing'], ['envelope', 'thing'], ['coin', 'thing'], ['stamp', 'thing'], ['wheel', 'thing'],
  ['engine', 'thing'], ['machine', 'thing'], ['instrument', 'thing'], ['piano', 'thing', { plural: 'pianos' }],
  ['guitar', 'thing'], ['drum', 'thing'], ['cart', 'thing'], ['boat', 'thing'], ['train', 'thing'],
  ['plane', 'thing'], ['car', 'thing'], ['lorry', 'thing'], ['scooter', 'thing'], ['box', 'thing', { plural: 'boxes' }],
  ['jar', 'thing'], ['cup', 'thing'], ['plate', 'thing'], ['spoon', 'thing'], ['fork', 'thing'],
  ['knife', 'thing', { plural: 'knives' }], ['towel', 'thing'], ['soap', 'thing'], ['tent', 'thing'],
  // ── animals ───────────────────────────────────────────────────────────────
  ['dog', 'animal'], ['cat', 'animal'], ['rabbit', 'animal'], ['horse', 'animal'],
  ['cow', 'animal'], ['sheep', 'animal', { plural: 'sheep' }], ['bird', 'animal'], ['fish', 'animal', { plural: 'fish' }],
  ['frog', 'animal'], ['duck', 'animal'], ['chicken', 'animal'], ['tiger', 'animal'], ['lion', 'animal'],
  ['elephant', 'animal'], ['monkey', 'animal'], ['panda', 'animal'], ['bear', 'animal'],
  ['wolf', 'animal', { plural: 'wolves' }], ['fox', 'animal', { plural: 'foxes' }], ['mouse', 'animal', { plural: 'mice' }],
  ['butterfly', 'animal'], ['bee', 'animal'], ['ant', 'animal'], ['spider', 'animal'], ['dolphin', 'animal'],
  ['whale', 'animal'], ['penguin', 'animal'], ['owl', 'animal'], ['turtle', 'animal'], ['goat', 'animal'],
  ['pig', 'animal'], ['kangaroo', 'animal'], ['giraffe', 'animal'],
  // ── places ────────────────────────────────────────────────────────────────
  ['library', 'place'], ['hospital', 'place'], ['museum', 'place'], ['park', 'place'],
  ['playground', 'place'], ['station', 'place'], ['airport', 'place'], ['market', 'place'],
  ['supermarket', 'place'], ['bakery', 'place'], ['restaurant', 'place'], ['zoo', 'place'],
  ['farm', 'place'], ['factory', 'place'], ['university', 'place'], ['laboratory', 'place'],
  ['theatre', 'place'], ['cinema', 'place'], ['gallery', 'place'], ['stadium', 'place'],
  ['village', 'place'], ['city', 'place'], ['town', 'place'], ['island', 'place'],
  ['mountain', 'place'], ['river', 'place'], ['forest', 'place'], ['desert', 'place'],
  ['beach', 'place', { plural: 'beaches' }], ['garden', 'place'], ['kitchen', 'place'], ['classroom', 'place'],
  ['school', 'place'], ['castle', 'place'], ['harbour', 'place'], ['harbor', 'place'], ['cafe', 'place'],
  ['Earth', 'place', { proper: true }], ['London', 'place', { proper: true }], ['China', 'place', { proper: true }],
  ['Paris', 'place', { proper: true }], ['Africa', 'place', { proper: true }], ['Mars', 'place', { proper: true }],
  // ── food ──────────────────────────────────────────────────────────────────
  ['apple', 'food'], ['banana', 'food'], ['orange', 'food'], ['bread', 'food', { uncount: true }],
  ['rice', 'food', { uncount: true }], ['soup', 'food', { uncount: true }], ['sandwich', 'food', { plural: 'sandwiches' }],
  ['pizza', 'food'], ['salad', 'food'], ['cheese', 'food', { uncount: true }], ['milk', 'food', { uncount: true }],
  ['water', 'food', { uncount: true }], ['egg', 'food'], ['cake', 'food'], ['biscuit', 'food'],
  ['tomato', 'food'], ['potato', 'food'], ['carrot', 'food'], ['chocolate', 'food', { uncount: true }],
  ['fruit', 'food', { uncount: true }], ['vegetable', 'food'], ['juice', 'food', { uncount: true }],
  ['tea', 'food', { uncount: true }], ['coffee', 'food', { uncount: true }], ['pasta', 'food', { uncount: true }],
  ['lemon', 'food'], ['strawberry', 'food'], ['pancake', 'food'], ['cereal', 'food', { uncount: true }],
  // ── events ────────────────────────────────────────────────────────────────
  ['flood', 'event'], ['storm', 'event'], ['festival', 'event'], ['concert', 'event'], ['match', 'event', { plural: 'matches' }],
  ['race', 'event'], ['competition', 'event'], ['holiday', 'event'], ['birthday', 'event'], ['journey', 'event'],
  ['trip', 'event'], ['accident', 'event'], ['fire', 'event'], ['earthquake', 'event'], ['parade', 'event'],
  ['party', 'event'], ['meeting', 'event'], ['lesson', 'event'], ['exam', 'event'], ['project', 'event'],
  ['experiment', 'event'], ['celebration', 'event'], ['performance', 'event'], ['exhibition', 'event'],
  ['picnic', 'event'], ['quiz', 'event'], ['test', 'event'], ['game', 'event'],
  // ── abstract / uncount ideas ──────────────────────────────────────────────
  ['courage', 'abstract', { uncount: true }], ['kindness', 'abstract', { uncount: true }], ['friendship', 'abstract', { uncount: true }],
  ['patience', 'abstract', { uncount: true }], ['honesty', 'abstract', { uncount: true }], ['freedom', 'abstract', { uncount: true }],
  ['health', 'abstract', { uncount: true }], ['knowledge', 'abstract', { uncount: true }], ['education', 'abstract', { uncount: true }],
  ['happiness', 'abstract', { uncount: true }], ['curiosity', 'abstract', { uncount: true }], ['teamwork', 'abstract', { uncount: true }],
  ['respect', 'abstract', { uncount: true }], ['peace', 'abstract', { uncount: true }], ['silence', 'abstract', { uncount: true }],
  ['memory', 'abstract'], ['idea', 'abstract'], ['problem', 'abstract'], ['question', 'abstract'], ['answer', 'abstract'],
  ['plan', 'abstract'], ['dream', 'abstract'], ['goal', 'abstract'], ['rule', 'abstract'], ['habit', 'abstract'],
  ['custom', 'abstract'], ['culture', 'abstract'], ['language', 'abstract'], ['science', 'abstract', { uncount: true }],
  ['history', 'abstract', { uncount: true }], ['music', 'abstract', { uncount: true }], ['nature', 'abstract', { uncount: true }],
  ['energy', 'abstract', { uncount: true }], ['electricity', 'abstract', { uncount: true }], ['gravity', 'abstract', { uncount: true }],
  ['weather', 'abstract', { uncount: true }], ['time', 'abstract', { uncount: true }], ['luck', 'abstract', { uncount: true }],
  ['news', 'abstract', { uncount: true }], ['information', 'abstract', { uncount: true }], ['advice', 'abstract', { uncount: true }],
  ['homework', 'abstract', { uncount: true }], ['work', 'abstract', { uncount: true }], ['money', 'abstract', { uncount: true }],
  ['fun', 'abstract', { uncount: true }], ['pollution', 'abstract', { uncount: true }], ['recycling', 'abstract', { uncount: true }],
  ['safety', 'abstract', { uncount: true }], ['recess', 'abstract', { uncount: true }], ['maths', 'abstract', { uncount: true }],
  // ── adjectives ────────────────────────────────────────────────────────────
  ['happy', 'adjective'], ['sad', 'adjective'], ['brave', 'adjective'], ['careful', 'adjective'], ['careless', 'adjective'],
  ['friendly', 'adjective'], ['kind', 'adjective'], ['quiet', 'adjective'], ['noisy', 'adjective'], ['busy', 'adjective'],
  ['clean', 'adjective'], ['dirty', 'adjective'], ['beautiful', 'adjective'], ['famous', 'adjective'], ['important', 'adjective'],
  ['useful', 'adjective'], ['dangerous', 'adjective'], ['safe', 'adjective'], ['difficult', 'adjective'], ['easy', 'adjective'],
  ['interesting', 'adjective'], ['boring', 'adjective'], ['exciting', 'adjective'], ['delicious', 'adjective'], ['fresh', 'adjective'],
  ['hot', 'adjective'], ['cold', 'adjective'], ['warm', 'adjective'], ['cool', 'adjective'], ['heavy', 'adjective'],
  ['light', 'adjective'], ['fast', 'adjective'], ['slow', 'adjective'], ['strong', 'adjective'], ['weak', 'adjective'],
  ['tired', 'adjective'], ['hungry', 'adjective'], ['thirsty', 'adjective'], ['healthy', 'adjective'], ['ill', 'adjective'],
  ['new', 'adjective'], ['old', 'adjective'], ['young', 'adjective'], ['big', 'adjective'], ['small', 'adjective'],
  ['huge', 'adjective'], ['tiny', 'adjective'], ['bright', 'adjective'], ['dark', 'adjective'], ['long', 'adjective'],
  ['short', 'adjective'], ['tall', 'adjective'], ['wide', 'adjective'], ['narrow', 'adjective'], ['expensive', 'adjective'],
  ['cheap', 'adjective'], ['modern', 'adjective'], ['ancient', 'adjective'], ['curious', 'adjective'], ['patient', 'adjective'],
  ['polite', 'adjective'], ['rude', 'adjective'], ['honest', 'adjective'], ['cheerful', 'adjective'], ['calm', 'adjective'],
  ['nervous', 'adjective'], ['proud', 'adjective'], ['grateful', 'adjective'], ['generous', 'adjective'], ['colourful', 'adjective'],
  ['colorful', 'adjective'], ['strange', 'adjective'], ['wonderful', 'adjective'], ['terrible', 'adjective'], ['amazing', 'adjective'],
  ['perfect', 'adjective'], ['popular', 'adjective'], ['crowded', 'adjective'], ['empty', 'adjective'], ['full', 'adjective'],
  ['soft', 'adjective'], ['hard', 'adjective'], ['sweet', 'adjective'], ['sour', 'adjective'], ['spicy', 'adjective'],
  ['wet', 'adjective'], ['dry', 'adjective'], ['windy', 'adjective'], ['sunny', 'adjective'], ['cloudy', 'adjective'],
  ['rainy', 'adjective'], ['snowy', 'adjective'], ['foggy', 'adjective'], ['lucky', 'adjective'], ['ready', 'adjective'],
  ['wrong', 'adjective'], ['right', 'adjective'], ['clever', 'adjective'], ['smart', 'adjective'], ['talented', 'adjective'],
  ['creative', 'adjective'], ['energetic', 'adjective'], ['thoughtful', 'adjective'], ['confident', 'adjective'], ['helpful', 'adjective'],
  // ── verbs ─────────────────────────────────────────────────────────────────
  ['help', 'verb'], ['visit', 'verb'], ['carry', 'verb'], ['open', 'verb'], ['close', 'verb'], ['clean', 'verb'],
  ['cook', 'verb'], ['bake', 'verb'], ['draw', 'verb'], ['paint', 'verb'], ['read', 'verb'], ['write', 'verb'],
  ['listen', 'verb'], ['watch', 'verb'], ['build', 'verb'], ['fix', 'verb'], ['repair', 'verb'], ['find', 'verb'],
  ['lose', 'verb'], ['buy', 'verb'], ['sell', 'verb'], ['bring', 'verb'], ['take', 'verb'], ['give', 'verb'],
  ['make', 'verb'], ['catch', 'verb'], ['throw', 'verb'], ['kick', 'verb'], ['climb', 'verb'], ['jump', 'verb'],
  ['walk', 'verb'], ['run', 'verb'], ['swim', 'verb'], ['ride', 'verb'], ['drive', 'verb'], ['fly', 'verb'],
  ['travel', 'verb'], ['explore', 'verb'], ['discover', 'verb'], ['learn', 'verb'], ['teach', 'verb'], ['study', 'verb'],
  ['explain', 'verb'], ['answer', 'verb'], ['ask', 'verb'], ['call', 'verb'],
  ['invite', 'verb'], ['protect', 'verb'], ['rescue', 'verb'], ['save', 'verb'], ['collect', 'verb'], ['plant', 'verb'],
  ['grow', 'verb'], ['water', 'verb'], ['feed', 'verb'], ['wash', 'verb'], ['cut', 'verb'], ['mix', 'verb'],
  ['pour', 'verb'], ['taste', 'verb'], ['smell', 'verb'], ['touch', 'verb'], ['hear', 'verb'], ['see', 'verb'],
  ['think', 'verb'], ['remember', 'verb'], ['forget', 'verb'], ['choose', 'verb'], ['decide', 'verb'], ['plan', 'verb'],
  ['try', 'verb'], ['finish', 'verb'], ['start', 'verb'], ['begin', 'verb'], ['stop', 'verb'], ['wait', 'verb'],
  ['hurry', 'verb'], ['smile', 'verb'], ['laugh', 'verb'], ['shout', 'verb'], ['whisper', 'verb'],
  ['talk', 'verb'], ['speak', 'verb'], ['say', 'verb'], ['tell', 'verb'], ['sing', 'verb'], ['dance', 'verb'],
  ['play', 'verb'], ['win', 'verb'], ['fight', 'verb'], ['share', 'verb'], ['send', 'verb'], ['show', 'verb'],
  ['hide', 'verb'], ['lock', 'verb'], ['push', 'verb'], ['pull', 'verb'], ['lift', 'verb'],
  ['turn', 'verb'], ['move', 'verb'], ['stay', 'verb'], ['live', 'verb'], ['sleep', 'verb'], ['wake', 'verb'],
  ['eat', 'verb'], ['drink', 'verb'], ['sit', 'verb'], ['stand', 'verb'], ['meet', 'verb'], ['follow', 'verb'],
  ['lead', 'verb'], ['join', 'verb'], ['leave', 'verb'], ['arrive', 'verb'], ['return', 'verb'], ['cross', 'verb'],
  ['pass', 'verb'], ['reach', 'verb'], ['hold', 'verb'], ['keep', 'verb'],
  
  ['clap', 'verb'], ['brush', 'verb'], ['count', 'verb'],
  ['measure', 'verb'], ['compare', 'verb'], ['describe', 'verb'], ['imagine', 'verb'], ['create', 'verb'], ['design', 'verb'],
  ['perform', 'verb'], ['celebrate', 'verb'], ['prepare', 'verb'], ['believe', 'verb'], ['practise', 'verb'],
  ['hope', 'verb'], ['wish', 'verb'], ['enjoy', 'verb'], ['hate', 'verb'], ['love', 'verb'], ['like', 'verb'], ['improve', 'verb'], ['repeat', 'verb'],
  // ── phrases (entry-specific frames) ───────────────────────────────────────
  ['look after', 'phrase', { frames: ['{PERSON} {S} the baby after school.', 'Can you {B} my dog this weekend?', 'The children {PAST} the garden last week.'] }],
  ['wake up', 'phrase', { frames: ['{PERSON} {S} at seven o’clock every morning.', 'The children {PAST} early yesterday.', 'I usually {B} before the alarm rings.'] }],
  ['get up', 'phrase', { frames: ['{PERSON} {S} at six o’clock every day.', 'The children {PAST} late on Saturday.', 'Please {B} and open the window.'] }],
  ['pick up', 'phrase', { frames: ['{PERSON} {S} the litter in the playground.', 'The students {PAST} the rubbish after lunch.', 'Let’s {B} the fallen leaves.'] }],
  ['put on', 'phrase', { frames: ['{PERSON} {S} a warm coat before school.', 'The children {PAST} their boots in the rain.', 'Please {B} your helmet.'] }],
  ['turn off', 'phrase', { frames: ['{PERSON} {S} the lights when leaving the room.', 'We {PAST} the computer after the lesson.', 'Please {B} the tap while you brush your teeth.'] }],
  ['turn on', 'phrase', { frames: ['{PERSON} {S} the tap to wash his hands.', 'The teacher {PAST} the projector.', 'Please {B} the lights.'] }],
  ['look for', 'phrase', { frames: ['{PERSON} {S} the missing keys.', 'The students {PAST} shells on the beach.', 'Let’s {B} the perfect spot for a picnic.'] }],
  ['take care of', 'phrase', { frames: ['{PERSON} {S} the class pet.', 'We {PAST} the garden during the holidays.', 'Please {B} your library book.'] }],
  ['run out of', 'phrase', { frames: ['{PERSON} {S} milk every weekend.', 'We {PAST} paper in the art lesson.', 'The class might {B} paint today.'] }],
  ['give up', 'phrase', { frames: ['{PERSON} never {S} easily.', 'The runners {PAST} after the storm.', 'Please don’t {B} so soon.'] }],
  ['find out', 'phrase', { frames: ['{PERSON} {S} how plants grow.', 'The class {PAST} the answer together.', 'Let’s {B} what happens next.'] }],
];

const LEXICON = new Map<string, LexEntry>();
for (const [word, pos, extra] of ROWS) {
  const entry: LexEntry = { word, pos, ...extra };
  LEXICON.set(word.toLowerCase(), entry);
}

export function lexiconSize(): number {
  return LEXICON.size;
}

/** Direct lookup by exact display form (case-insensitive). */
export function lookupLexicon(word: string): LexEntry | null {
  return LEXICON.get(word.trim().toLowerCase()) ?? null;
}

/** Look up a single verb token (handles inflected forms through the inflection table). */
export function lookupVerb(tokenRaw: string): { entry: LexEntry; forms: VerbForms; base: string; surface: string } | null {
  const token = tokenRaw.trim().toLowerCase();
  if (!token) return null;
  const direct = LEXICON.get(token);
  if (direct?.pos === 'verb') {
    return { entry: direct, forms: verbForms(direct.word), base: direct.word, surface: token };
  }
  const base = toBaseForm(token);
  if (base) {
    const entry = LEXICON.get(base);
    if (entry?.pos === 'verb') return { entry, forms: verbForms(base), base, surface: token };
  }
  return null;
}

/** Look up a phrasal phrase such as "look after" or "looked after". */
export function lookupPhrase(phraseRaw: string): { entry: LexEntry; base: string; particle: string; surfaceFirst: string; count: number } | null {
  const words = phraseRaw.trim().replace(/\s+/g, ' ').split(' ');
  if (words.length < 2) return null;
  const direct = LEXICON.get(words.join(' ').toLowerCase());
  if (direct?.pos === 'phrase') {
    const parts = direct.word.split(' ');
    return { entry: direct, base: parts[0], particle: parts.slice(1).join(' '), surfaceFirst: words[0].toLowerCase(), count: parts.length };
  }
  // Inflected first word + particle(s), e.g. "looked after".
  const base = toBaseForm(words[0]);
  if (base) {
    const entry = LEXICON.get(`${base} ${words.slice(1).join(' ').toLowerCase()}`);
    if (entry?.pos === 'phrase') {
      return { entry, base, particle: words.slice(1).join(' ').toLowerCase(), surfaceFirst: words[0].toLowerCase(), count: words.length };
    }
  }
  return null;
}

export function isVerbForm(token: string): boolean {
  return lookupVerb(token) !== null;
}

/** Plural for a count noun (irregular overrides first). */
export function pluralOf(entry: LexEntry): string {
  if (entry.plural) return entry.plural;
  const words = entry.word.split(' ');
  const last = words[words.length - 1];
  const pl = pluralNoun(last.toLowerCase());
  words[words.length - 1] = matchCase(last, pl);
  return words.join(' ');
}

/** Plural when only the display text is known (not in the lexicon). */
export function pluralOfText(display: string): string {
  const entry = lookupLexicon(display);
  if (entry) return pluralOf(entry);
  const words = display.trim().split(/\s+/);
  if (words.length === 0) return display;
  const last = words[words.length - 1];
  words[words.length - 1] = matchCase(last, pluralNoun(last.toLowerCase()));
  return words.join(' ');
}

export function matchCase(original: string, replacement: string): string {
  if (!original) return replacement;
  if (original === original.toUpperCase() && original !== original.toLowerCase()) return replacement.toUpperCase();
  if (original[0] === original[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
  return replacement;
}

/** "a" / "an" for a singular count noun phrase, with trailing space. '' for proper or uncount nouns. */
export function indefiniteArticle(entry: LexEntry | null, display: string): string {
  if (entry?.proper || entry?.uncount || entry?.pluralOnly) return '';
  const first = display.trim().split(/\s+/)[0] ?? '';
  if (!first) return '';
  if (/^[A-Z][a-z]/.test(first)) return '';
  return /^[aeiou]/i.test(first) ? 'an ' : 'a ';
}

/** Article for a noun phrase used in object position: "a/an" for count nouns, "some" for uncount foods, "" otherwise. */
export function objectArticle(entry: LexEntry | null, display: string): string {
  if (entry?.uncount) return entry.pos === 'food' ? 'some ' : '';
  return indefiniteArticle(entry, display);
}

export { IRREGULAR_VERBS };
