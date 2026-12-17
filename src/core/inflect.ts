/**
 * Small English inflection helpers used by the local sentence engine, plus the irregular verb table.
 * British and American spelling both accepted on lookup; output follows the lesson spelling preference
 * for the handful of verbs that differ (practise / practice).
 */
export interface VerbForms {
  past: string;
  pp: string;
  ing: string;
  third: string;
}

/** base → [past, past participle, -ing (optional, regular rules otherwise)] */
const IRREGULAR: Record<string, [string, string, string?]> = {
  be: ['was', 'been', 'being'],
  become: ['became', 'become'],
  begin: ['began', 'begun', 'beginning'],
  bite: ['bit', 'bitten'],
  blow: ['blew', 'blown'],
  break: ['broke', 'broken'],
  bring: ['brought', 'brought'],
  build: ['built', 'built'],
  burn: ['burnt', 'burnt'],
  buy: ['bought', 'bought'],
  catch: ['caught', 'caught'],
  choose: ['chose', 'chosen'],
  come: ['came', 'come', 'coming'],
  cost: ['cost', 'cost'],
  cut: ['cut', 'cut', 'cutting'],
  deal: ['dealt', 'dealt'],
  dig: ['dug', 'dug', 'digging'],
  draw: ['drew', 'drawn'],
  drink: ['drank', 'drunk'],
  drive: ['drove', 'driven', 'driving'],
  eat: ['ate', 'eaten'],
  fall: ['fell', 'fallen'],
  feed: ['fed', 'fed'],
  feel: ['felt', 'felt'],
  fight: ['fought', 'fought'],
  find: ['found', 'found'],
  fly: ['flew', 'flown'],
  forget: ['forgot', 'forgotten', 'forgetting'],
  freeze: ['froze', 'frozen', 'freezing'],
  get: ['got', 'got', 'getting'],
  give: ['gave', 'given', 'giving'],
  go: ['went', 'gone', 'going'],
  grow: ['grew', 'grown'],
  hear: ['heard', 'heard'],
  hide: ['hid', 'hidden', 'hiding'],
  hit: ['hit', 'hit', 'hitting'],
  hold: ['held', 'held'],
  hurt: ['hurt', 'hurt'],
  keep: ['kept', 'kept'],
  know: ['knew', 'known'],
  lay: ['laid', 'laid'],
  lead: ['led', 'led'],
  leave: ['left', 'left', 'leaving'],
  lend: ['lent', 'lent'],
  let: ['let', 'let', 'letting'],
  lose: ['lost', 'lost', 'losing'],
  make: ['made', 'made', 'making'],
  mean: ['meant', 'meant'],
  meet: ['met', 'met'],
  pay: ['paid', 'paid'],
  put: ['put', 'put', 'putting'],
  read: ['read', 'read'],
  ride: ['rode', 'ridden', 'riding'],
  ring: ['rang', 'rung'],
  rise: ['rose', 'risen', 'rising'],
  run: ['ran', 'run', 'running'],
  say: ['said', 'said'],
  see: ['saw', 'seen', 'seeing'],
  sell: ['sold', 'sold'],
  send: ['sent', 'sent'],
  set: ['set', 'set', 'setting'],
  shake: ['shook', 'shaken', 'shaking'],
  shine: ['shone', 'shone', 'shining'],
  shoot: ['shot', 'shot'],
  show: ['showed', 'shown'],
  shut: ['shut', 'shut', 'shutting'],
  sing: ['sang', 'sung'],
  sink: ['sank', 'sunk'],
  sit: ['sat', 'sat', 'sitting'],
  sleep: ['slept', 'slept'],
  slide: ['slid', 'slid', 'sliding'],
  smell: ['smelt', 'smelt'],
  speak: ['spoke', 'spoken'],
  spell: ['spelt', 'spelt'],
  spend: ['spent', 'spent'],
  stand: ['stood', 'stood'],
  steal: ['stole', 'stolen'],
  stick: ['stuck', 'stuck'],
  swim: ['swam', 'swum', 'swimming'],
  take: ['took', 'taken', 'taking'],
  teach: ['taught', 'taught'],
  tear: ['tore', 'torn'],
  tell: ['told', 'told'],
  think: ['thought', 'thought'],
  throw: ['threw', 'thrown'],
  understand: ['understood', 'understood'],
  wake: ['woke', 'woken', 'waking'],
  wear: ['wore', 'worn'],
  win: ['won', 'won', 'winning'],
  write: ['wrote', 'written', 'writing'],
};

const VOWELS = 'aeiou';
const isVowel = (ch: string) => VOWELS.includes(ch);

/** Four-letter CVC words stressed on the first syllable — they do NOT double (open → opened, visit → visited). */
const NO_DOUBLE = new Set(['open', 'visit', 'offer', 'enter', 'cover', 'order', 'listen', 'happen', 'wonder', 'answer', 'gather', 'whisper', 'limit', 'edit', 'exit', 'iron']);

/** Short CVC words double their final consonant (stop → stopped, clap → clapping). */
function shouldDouble(base: string): boolean {
  if (base.length > 4 || base.length < 3) return false;
  if (NO_DOUBLE.has(base)) return false;
  const n = base.length;
  const last = base[n - 1];
  if (!/[bcdfgklmnprstvz]/.test(last)) return false;
  if (!isVowel(base[n - 2])) return false;
  return !isVowel(base[n - 3]);
}

export function thirdPerson(base: string): string {
  if (base === 'be') return 'is';
  if (base === 'have') return 'has';
  if (/(s|x|z|ch|sh|o)$/.test(base)) return base + 'es';
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ies';
  return base + 's';
}

export function pastRegular(base: string): string {
  if (base.endsWith('e')) return base + 'd';
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ied';
  if (shouldDouble(base)) return base + base[base.length - 1] + 'ed';
  return base + 'ed';
}

export function ingForm(base: string): string {
  if (base.endsWith('ie')) return base.slice(0, -2) + 'ying';
  if (base.endsWith('ee') || base.endsWith('oe') || base.endsWith('ye')) return base + 'ing';
  if (base.endsWith('e')) return base.slice(0, -1) + 'ing';
  if (shouldDouble(base)) return base + base[base.length - 1] + 'ing';
  return base + 'ing';
}

/** -o nouns that take -es (potatoes, tomatoes, heroes, echoes…). Most -o nouns just take -s. */
const O_ES = new Set(['potato', 'tomato', 'hero', 'echo', 'torpedo', 'veto', 'volcano', 'mosquito']);

export function pluralNoun(base: string): string {
  if (/(s|x|z|ch|sh)$/.test(base)) return base + 'es';
  if (/[^aeiou]y$/.test(base)) return base.slice(0, -1) + 'ies';
  if (base.endsWith('o') && O_ES.has(base)) return base + 'es';
  return base + 's';
}

/** All inflected forms for a verb base (lower-case). */
export function verbForms(baseRaw: string): VerbForms {
  const base = baseRaw.toLowerCase();
  const irr = IRREGULAR[base];
  const past = irr ? irr[0] : pastRegular(base);
  const pp = irr ? irr[1] : past;
  const irrIng = irr?.[2];
  const ing = irrIng ?? (base.endsWith('ing') && irr ? base : ingForm(base));
  return { past, pp, ing, third: irr && base !== 'be' ? (base === 'have' ? 'has' : base === 'go' || base === 'do' ? base + 'es' : thirdPerson(base)) : thirdPerson(base) };
}

export const IRREGULAR_VERBS = IRREGULAR;

/** Convert an inflected verb surface (e.g. "running", "ate", "helps") back to a base form for lookup. */
export function toBaseForm(surfaceRaw: string): string | null {
  const surface = surfaceRaw.toLowerCase().trim();
  if (!surface) return null;
  for (const [base, forms] of Object.entries(IRREGULAR)) {
    if (base === surface) return base;
    if (forms[0] === surface || forms[1] === surface || forms[2] === surface) return base;
  }
  if (surface.endsWith('ing') && surface.length > 4) {
    const stem = surface.slice(0, -3);
    const candidates = [stem, stem + 'e'];
    if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) candidates.push(stem.slice(0, -1));
    for (const c of candidates) {
      const forms = verbForms(c);
      if (forms.ing === surface) return c;
    }
  }
  if (surface.endsWith('ed') && surface.length > 3) {
    const stem = surface.slice(0, -2);
    const candidates: string[] = [];
    if (stem.endsWith('i')) candidates.push(stem.slice(0, -1) + 'y');
    candidates.push(stem, stem + 'e', stem.slice(0, -1));
    for (const c of candidates) {
      if (c.length >= 2 && pastRegular(c) === surface) return c;
    }
  }
  if (surface.endsWith('ies') && surface.length > 4) {
    const c = surface.slice(0, -3) + 'y';
    if (pastRegular(c) === surface || thirdPerson(c) === surface) return c;
  }
  if (surface.endsWith('es') && surface.length > 3) {
    const c = surface.slice(0, -2);
    if (thirdPerson(c) === surface) return c;
  }
  if (surface.endsWith('s') && surface.length > 2) {
    const c = surface.slice(0, -1);
    if (thirdPerson(c) === surface) return c;
  }
  return null;
}
