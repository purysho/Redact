/**
 * Curated local sentence frames (blueprint §05 "Local mode").
 *
 * Every frame is grammatical English using a slot in place of the target word. Frames are tagged with the
 * minimum learner level at which they are appropriate. `min` is the level rank: pre-A1=0 … C1=5.
 *
 * Noun slots:   {aN} a firefighter / an apple / water   {A_N} capitalised
 *               {theN} the firefighter / London          {n} firefighter   {N} Firefighter
 *               {pl} firefighters   {Pl} Firefighters     {obj} a firefighter / courage
 * Verb slots:   {SUBJ} The doctor …  {S} helps  {B} help  {PAST} helped  {PP} helped  {ING} helping  {OBJ} <verb's object>
 *               {BE} is  {WAS} was  {ADV} every day …  {capital} My neighbour
 * Phrase slots: {PERSON} The teacher  {S} {PAST} {B} {ING}
 */
import type { LearnerLevel, PartOfSpeech, SubjectTheme, TenseKey } from './types';

export const LEVEL_RANK: Record<LearnerLevel, number> = { 'pre-A1': 0, A1: 1, A2: 2, B1: 3, B2: 4, C1: 5 };

export interface Frame {
  t: string;
  min: number;
  /** Optional subject theme restriction for vocabulary frames. */
  theme?: SubjectTheme;
}

/** Pools used to fill generic slots. */
export const SUBJECT_PEOPLE = [
  'My neighbour',
  'The doctor',
  'The coach',
  'Our librarian',
  'The mechanic',
  'The chef',
  'The driver',
  'The scientist',
  'The volunteer',
  'The artist',
  'The nurse',
  'The farmer',
];

export const ADVERBS_BY_RANK: string[][] = [
  ['every day', 'every morning', 'after school'],
  ['every day', 'every morning', 'after school', 'at the weekend', 'every evening'],
  ['every day', 'at the weekend', 'twice a week', 'after dinner'],
  ['every day', 'whenever possible', 'at the weekend'],
  ['whenever possible', 'without complaint', 'at the weekend'],
  ['whenever possible', 'without hesitation', 'when time allows'],
];

export const PHRASE_PERSON = ['The teacher', 'My neighbour', 'The coach', 'Our librarian', 'The scientist'];

/** Frames that work for any person noun. */
export const PERSON_FRAMES: Frame[] = [
  { t: '{A_N} is here.', min: 0 },
  { t: '{A_N} is very kind.', min: 0 },
  { t: 'Look! {A_N} is smiling.', min: 0 },
  { t: '{A_N} lives in our town.', min: 1 },
  { t: '{theN} is talking to a friend.', min: 1 },
  { t: 'We saw {aN} at the park yesterday.', min: 1 },
  { t: '{A_N} is busy today.', min: 1 },
  { t: '{A_N} has lived in our town for three years.', min: 2 },
  { t: 'Yesterday, we met {aN} near the library.', min: 2 },
  { t: '{theN} usually walks to work with a friend.', min: 2 },
  { t: '{theN}, who lives next door, is always friendly.', min: 3 },
  { t: '{theN} has been living in our town since September.', min: 3 },
  { t: '{theN} said that the long day had been difficult but rewarding.', min: 4 },
  { t: 'Having lived in our town for many years, {theN} is well known to everyone.', min: 5 },
];

export const THING_FRAMES: Frame[] = [
  { t: '{A_N} is here.', min: 0 },
  { t: 'Look! {A_N} is on the table.', min: 0 },
  { t: '{theN} is on the table.', min: 1 },
  { t: 'I can see {aN} in the classroom.', min: 1 },
  { t: 'Where is {theN}?', min: 1 },
  { t: '{A_N} is very useful.', min: 1 },
  { t: '{theN} was on the table a moment ago.', min: 2 },
  { t: 'We used {aN} in the science lesson yesterday.', min: 2 },
  { t: '{theN} has been kept in the cupboard since last Monday.', min: 3 },
  { t: 'Although {theN} looked old, it was still strong enough to use.', min: 4 },
  { t: 'So useful was {theN} that every student wanted to borrow it.', min: 5 },
];

export const ANIMAL_FRAMES: Frame[] = [
  { t: '{A_N} is here.', min: 0 },
  { t: 'Look! {A_N} is running.', min: 0 },
  { t: '{theN} is in the garden.', min: 1 },
  { t: 'I can see {aN} near the tree.', min: 1 },
  { t: '{A_N} likes to play.', min: 1 },
  { t: '{theN} was sleeping under the tree yesterday.', min: 2 },
  { t: 'The children fed {aN} at the farm last week.', min: 2 },
  { t: '{theN}, which lives in the forest, is difficult to find.', min: 3 },
  { t: 'If we protect {theN}, many other animals will benefit too.', min: 4 },
  { t: 'Rarely have we seen {aN} so close to the village.', min: 5 },
];

export const PLACE_FRAMES: Frame[] = [
  { t: '{A_N} is big.', min: 0 },
  { t: 'Look! {A_N} is over there.', min: 0 },
  { t: '{theN} is near our school.', min: 1 },
  { t: 'We visited {theN} on Saturday.', min: 1 },
  { t: 'We went to {theN} with our class last week.', min: 2 },
  { t: '{theN} was very crowded last Saturday.', min: 2 },
  { t: '{theN}, where my aunt works, is open every day.', min: 3 },
  { t: 'If you ever visit {theN}, you will find something interesting to see.', min: 4 },
  { t: 'Having visited {theN} twice, the students agreed it was unforgettable.', min: 5 },
];

export const FOOD_FRAMES: Frame[] = [
  { t: 'I like {n}.', min: 0 },
  { t: '{N} is nice.', min: 0 },
  { t: 'Look! {A_N} is on the table.', min: 0 },
  { t: '{theN} is on the table.', min: 1 },
  { t: 'I would like {aN}, please.', min: 1 },
  { t: 'We need {aN} for the picnic.', min: 1 },
  { t: '{theN} was delicious at breakfast this morning.', min: 2 },
  { t: 'We bought {aN} at the market yesterday.', min: 2 },
  { t: '{theN} has become more expensive this year.', min: 3 },
  { t: 'Our teacher says that {n} is an important part of a healthy breakfast.', min: 3 },
  { t: 'The recipe, which my grandmother taught me, uses {aN} and fresh herbs.', min: 4 },
  { t: '{N} is so popular in our school canteen that it sells out before lunch.', min: 5 },
];

export const EVENT_FRAMES: Frame[] = [
  { t: 'Look! {A_N} is starting.', min: 0 },
  { t: '{A_N} is here.', min: 0 },
  { t: '{theN} is today.', min: 1 },
  { t: 'We are ready for {theN}.', min: 1 },
  { t: 'Everyone is talking about {theN}.', min: 1 },
  { t: 'We had {aN} at school last week.', min: 2 },
  { t: 'Nobody expected {theN} to last so long.', min: 3 },
  { t: '{theN} has become the most talked-about event of the year.', min: 3 },
  { t: 'Although {theN} was unexpected, everyone stayed calm and helped.', min: 4 },
  { t: 'No sooner had {theN} begun than the whole town started talking about it.', min: 5 },
];

export const ABSTRACT_FRAMES: Frame[] = [
  { t: '{N} is important.', min: 0 },
  { t: 'We need {obj} every day.', min: 0 },
  { t: '{theN} is important to everyone.', min: 1 },
  { t: 'We can learn a lot from {obj}.', min: 1 },
  { t: 'Everyone needs {obj} in difficult times.', min: 1 },
  { t: 'In my opinion, {obj} matters more than money.', min: 2 },
  { t: '{theN} has played an important part in our class this term.', min: 3 },
  { t: 'Although {obj} can be difficult to measure, it is often the key to success.', min: 4 },
  { t: 'What impressed the judges most was not {theN} itself, but the determination behind it.', min: 5 },
];

export const ADJECTIVE_FRAMES: Frame[] = [
  { t: 'It is {adj}.', min: 0 },
  { t: 'Look! It is {adj}.', min: 0 },
  { t: 'This is {adj}.', min: 0 },
  { t: 'It looks very {adj} today.', min: 1 },
  { t: 'I think it is very {adj}.', min: 1 },
  { t: 'It was really {adj}.', min: 2 },
  { t: 'Everyone agreed that it was very {adj}.', min: 2 },
  { t: 'It was so {adj} that we talked about it all day.', min: 3 },
  { t: 'Nobody expected it to be so {adj}.', min: 4 },
  { t: 'Rarely had they seen anything so {adj}.', min: 5 },
];

export function nounFramesFor(pos: PartOfSpeech | undefined): Frame[] {
  switch (pos) {
    case 'person':
      return PERSON_FRAMES;
    case 'animal':
      return ANIMAL_FRAMES;
    case 'place':
      return PLACE_FRAMES;
    case 'food':
      return FOOD_FRAMES;
    case 'event':
      return EVENT_FRAMES;
    case 'abstract':
      return ABSTRACT_FRAMES;
    case 'thing':
    default:
      return THING_FRAMES;
  }
}

/** Verb frames by tense. `{OBJ}` is the verb's object phrase; `{ADV}` a frequency/time adverbial. */
export const VERB_FRAMES: Record<TenseKey, Frame[]> = {
  'present-simple': [
    { t: '{SUBJ_CAP} can {B} {OBJ} well.', min: 0 },
    { t: '{SUBJ_CAP} {S} {OBJ} {ADV}.', min: 1 },
    { t: '{ADV_CAP}, {SUBJ_L} {S} {OBJ}.', min: 1 },
    { t: '{SUBJ_CAP} often {S} {OBJ} {ADV}.', min: 2 },
    { t: '{SUBJ_CAP} usually {S} {OBJ} with great care.', min: 2 },
    { t: 'Although {SUBJ_L} is busy, they still find time to {B} {OBJ}.', min: 3 },
    { t: 'Whenever there is a chance, {SUBJ_L} {S} {OBJ} with real enthusiasm.', min: 4 },
    { t: '{SUBJ_CAP}, who is known for being patient, {S} {OBJ} without complaint.', min: 5 },
  ],
  'present-continuous': [
    { t: '{SUBJ_CAP} {BE} {ING} {OBJ} right now.', min: 0 },
    { t: 'Look! {SUBJ} {BE} {ING} {OBJ}.', min: 1 },
    { t: 'At the moment, {SUBJ_L} {BE} {ING} {OBJ}.', min: 1 },
    { t: 'Right now, {SUBJ_L} {BE} busy {ING} {OBJ} for the whole class.', min: 3 },
    { t: '{SUBJ_CAP} {BE} said to be {ING} {OBJ} at the moment.', min: 4 },
    { t: 'It is clear that {SUBJ_L} {BE} {ING} {OBJ} with great care.', min: 5 },
  ],
  'past-simple': [
    { t: 'Yesterday, {SUBJ_L} {PAST} {OBJ}.', min: 0 },
    { t: 'Yesterday, {SUBJ_L} {PAST} {OBJ} after school.', min: 1 },
    { t: 'Last week, {SUBJ_L} {PAST} {OBJ} with a friend.', min: 2 },
    { t: '{SUBJ_CAP} {PAST} {OBJ} last Saturday, and everyone was very happy.', min: 3 },
    { t: 'After the long meeting, {SUBJ_L} {PAST} {OBJ} even though it was late.', min: 4 },
    { t: 'Not until everyone had left did {SUBJ_L} finally {B} {OBJ}.', min: 5 },
  ],
  'past-continuous': [
    { t: 'At three o’clock yesterday, {SUBJ_L} {WAS} {ING} {OBJ}.', min: 1 },
    { t: 'While the others were resting, {SUBJ_L} {WAS} {ING} {OBJ}.', min: 2 },
    { t: '{SUBJ_CAP} {WAS} {ING} {OBJ} when the phone suddenly rang.', min: 3 },
    { t: 'It was clear that {SUBJ_L} {WAS} {ING} {OBJ} with great care.', min: 4 },
    { t: 'Little did anyone know that {SUBJ_L} {WAS} {ING} {OBJ} all afternoon.', min: 5 },
  ],
  future: [
    { t: 'Tomorrow, {SUBJ_L} will {B} {OBJ}.', min: 0 },
    { t: 'Next week, {SUBJ_L} is going to {B} {OBJ}.', min: 1 },
    { t: 'Next Saturday, {SUBJ_L} will {B} {OBJ} with a friend.', min: 2 },
    { t: 'By next Friday, {SUBJ_L} will have {PP} {OBJ}.', min: 3 },
    { t: '{SUBJ_CAP} will be {ING} {OBJ} while the rest of the team prepares the room.', min: 4 },
    { t: 'By the time the term ends, {SUBJ_L} will have {PP} {OBJ} many times.', min: 5 },
  ],
  'present-perfect': [
    { t: '{SUBJ_CAP} has just {PP} {OBJ}.', min: 1 },
    { t: '{SUBJ_CAP} has {PP} {OBJ} many times this year.', min: 2 },
    { t: '{SUBJ_CAP} has already {PP} {OBJ} twice this week.', min: 2 },
    { t: '{SUBJ_CAP} has been {ING} {OBJ} since early this morning.', min: 3 },
    { t: 'It is the first time that {SUBJ_L} has {PP} {OBJ} without any help.', min: 4 },
    { t: 'Never before has {SUBJ_L} {PP} {OBJ} so confidently.', min: 5 },
  ],
  mixed: [],
};

export function tenseFramesFor(tense: TenseKey): Frame[] {
  return tense === 'mixed' ? VERB_FRAMES['present-simple'] : VERB_FRAMES[tense];
}

/** Tenses used for the "mixed" preference, by minimum level rank. */
export const MIXED_TENSES: { tense: TenseKey; min: number }[] = [
  { tense: 'present-simple', min: 0 },
  { tense: 'present-continuous', min: 1 },
  { tense: 'past-simple', min: 1 },
  { tense: 'future', min: 1 },
  { tense: 'present-perfect', min: 2 },
  { tense: 'past-continuous', min: 2 },
];

/**
 * Running-text frames for teacher-tagged words that are not in the local lexicon. They avoid claiming
 * natural collocations: the UI marks these cards "Check phrasing".
 */
export const GENERIC_NOUN_FRAMES: Frame[] = [
  { t: 'This is {aN}.', min: 0 },
  { t: '{A_N} is here.', min: 0 },
  { t: 'We talked about {theN} in class.', min: 1 },
  { t: 'I saw {aN} near the school yesterday.', min: 1 },
  { t: 'The teacher wrote {theN} on the board.', min: 2 },
  { t: 'Everyone agreed that {theN} was important.', min: 3 },
  { t: 'Although {theN} seemed simple at first, it was worth studying closely.', min: 4 },
];

export const GENERIC_VERB_FRAMES: Frame[] = [
  { t: '{SUBJ_CAP} can {B} well.', min: 0 },
  { t: '{SUBJ_CAP} {S} every day.', min: 1 },
  { t: 'Yesterday, {SUBJ_L} {PAST} after school.', min: 1 },
  { t: '{SUBJ_CAP} {BE} {ING} right now.', min: 1 },
  { t: 'Next week, {SUBJ_L} will {B} again.', min: 1 },
];

export const GENERIC_ADJECTIVE_FRAMES: Frame[] = ADJECTIVE_FRAMES;
