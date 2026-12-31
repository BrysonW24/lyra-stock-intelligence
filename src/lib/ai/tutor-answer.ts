/**
 * The tutor's answers, written by code with no model (learn-ai-v3.html). Every lesson, question and reason here is one
 * Lyra already has: a lesson's own check question, the reader's own shares, a figure from the last scan. It knows every
 * lesson, so Ask loads it only when it is asked for (tutor-ask.ts).
 */
import { learnLinksFor } from '@/lib/ai/learn-links';
import type { TutorBook, TutorCardData, TutorQuestion, TutorReply, TutorTrial } from '@/lib/ai/tutor-question';
import { LESSON_COUNT, TRACKS, lessonLink, type Lesson, type Track } from '@/lib/lessons';
import { lessonsLearned, nextLesson, type LearnProgress } from '@/lib/learn-progress';
import { wholeMoneyNamed } from '@/lib/money-named';

/** The one lesson whose sum can be worked on any holding: its exit is 5% below the price, as its own question has it. */
const RISK = 'risk-comes-first';
const FALL = 5;
const QUESTIONS = 3;
const ROWS = 3;

interface Placed {
  track: Track;
  lesson: Lesson;
  n: number;
}
const ALL: Placed[] = TRACKS.flatMap((track) => track.lessons.map((lesson, index) => ({ track, lesson, n: index + 1 })));
const byId = (id: string) => ALL.find(({ lesson }) => lesson.id === id);
const pageOf = ({ track, lesson }: Placed) => lessonLink(track.id, lesson.id);

const letters = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The lesson the reader's words name: its own title, else the one Learn's word list gives them. Null when none is. */
export function lessonNamed(about: string): Placed | null {
  const words = letters(about).replace(/^the lesson (?:on |about |called )?/, '');
  if (!words) return null;
  const titled = ALL.find(({ lesson }) => letters(lesson.title) === words);
  if (titled) return titled;
  const [link] = learnLinksFor(about, 1);
  return ALL.find((placed) => pageOf(placed) === link?.href) ?? null;
}

/**
 * Two lessons put their question to a made-up investor or company. In a quiz it is asked with none, as the drawing has
 * it; the sum and the right answer are the lesson's own.
 */
const WORDED: Readonly<Record<string, Pick<TutorQuestion, 'line' | 'answers' | 'right'>>> = {
  [RISK]: {
    line: ['An exit sits 5% below the price, and the most to lose is $100.', 'How much can go in?'].join(' '),
    answers: [
      { value: '100', label: '$100', why: 'That is the most to lose, not the amount that goes in.' },
      { value: '2000', label: '$2,000', why: '5% of $2,000 is $100.' },
      { value: '10000', label: '$10,000', why: '5% of $10,000 is $500, five times the most to lose.' },
    ],
    right: '2000',
  },
};
const MADE_UP: ReadonlyArray<[RegExp, string]> = [[/\bHarbour Bakery\b/g, 'a company']];

/** A lesson's own check question in words, or null where it is answered on a picture. */
export function questionOf({ track, lesson }: Placed): TutorQuestion | null {
  const page = { id: lesson.id, title: lesson.title, href: lessonLink(track.id, lesson.id) };
  const worded = WORDED[lesson.id];
  if (worded) return { ...page, ...worded };
  const without = (text: string) => MADE_UP.reduce((said, [name, plain]) => said.replace(name, plain), text);
  for (const card of lesson.cards) {
    if (card.kind !== 'question' || card.on || card.answers.some((answer) => answer.picture || answer.spot || answer.shows)) continue;
    return { ...page, line: without(card.line), answers: card.answers.map(({ value, label, why }) => ({ value, label: without(label), why: without(why) })), right: card.right };
  }
  return null;
}

/** "Two", for a count at the start of a sentence or in one. A larger one is its figure. */
const NUMBERS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const inWords = (count: number) => NUMBERS[count] ?? String(count);
const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const startLink = (placed: Placed) => ({ label: `Start ${placed.lesson.title}`, href: pageOf(placed) });
const firstOpen = (progress: LearnProgress): Placed | null => {
  const next = nextLesson(progress);
  return next ? (ALL.find(({ track, n }) => track.id === next.track.id && n === next.n) ?? null) : null;
};
const said = (lines: readonly string[]) => lines.join('\n');
const plainReply = (lines: string[], link?: TutorReply['link'], suggestions: string[] = []): TutorReply => ({ text: said(lines), said: said(lines), suggestions, ...(link ? { link } : {}) });

export const SIGN_IN_FIRST = plainReply(['Sign in and Lyra can show a lesson on what you hold.', 'Without an account, it can quiz you and say what to learn next.'], { label: 'Sign in', href: '/auth/login' }, ['What should I learn next?']);

/** What the largest part is called. With a name left out (no price, or no exchange rate), it may not be their biggest. */
export function biggestWords({ parts, held }: Pick<TutorBook, 'parts' | 'held'>): string {
  if (held > parts.length) return 'the biggest holding Lyra could count';
  return parts.length > 1 ? 'your biggest holding' : 'your one holding';
}

/**
 * "Risk comes first" on the reader's biggest holding. Null when another lesson is named: none of the rest has a sum that
 * fits a holding, so Ask answers that one as it did before.
 */
export function explainReply(about: string, book: TutorBook | null): TutorReply | null {
  const placed = about ? lessonNamed(about) : byId(RISK);
  if (placed?.lesson.id !== RISK) return null;
  const lesson = { id: RISK, title: placed.lesson.title, href: pageOf(placed) };
  const open = { label: `Open ${lesson.title}`, href: lesson.href };
  if (!book) return plainReply(['Lyra could not read your portfolio just now.', 'The lesson still opens.'], open);
  const [first] = book.parts;
  if (!first) {
    return book.unread
      ? plainReply([book.unread, 'So it is not worked out on your holdings.', 'The lesson still opens.'], open)
      : plainReply(['You have no holdings in Lyra yet.', 'Add one, and Lyra can work this lesson out on it.'], { label: 'Open portfolio', href: '/portfolio' }, ['Quiz me on risk comes first']);
  }
  // Worked from the whole figure beside it, so the two agree to the reader.
  const worth = Math.round(first.value);
  const loss = Math.round((worth * FALL) / 100);
  const heading = `The lesson: pick the loss first, then the size.\nHere it is on ${biggestWords(book)}.`;
  return {
    text: heading,
    said: said([
      heading,
      `${first.symbol} is ${Math.round(first.share)}% of ${book.held > book.parts.length ? 'what Lyra could count' : 'the portfolio'}, worth ${wholeMoneyNamed(worth, book.currency)}.`,
      `A fall to an exit ${FALL}% below the price would lose ${wholeMoneyNamed(loss, book.currency)}.`,
      'It is a sum from the holdings, not a forecast.',
    ]),
    tutor: { kind: 'explain', heading, words: biggestWords(book), book, fall: FALL, loss, lesson },
    suggestions: ['Quiz me on this', 'Try a size with pretend money'],
  };
}

/** A card's answer in words, with the right one, for a follow-up. */
const questionSaid = (question: TutorQuestion) =>
  said([`Quiz: ${question.title}`, question.line, ...question.answers.map(({ label }) => `- ${label}`), `The answer is ${question.answers.find(({ value }) => value === question.right)?.label}.`]);

/** The question at `at`, on a card of its own: what comes after it is one tap away. */
export function quizAt(questions: TutorQuestion[], at: number): TutorReply {
  const question = questions[at]!;
  return {
    text: `Quiz: ${question.title}`,
    said: questionSaid(question),
    tutor: { kind: 'quiz', questions, at, picked: null },
    suggestions: [at + 1 < questions.length ? 'Next question' : 'What should I learn next?'],
    link: { label: 'Open the lesson', href: question.href },
  };
}

/**
 * Up to three check questions: the lesson that was named first, then lessons finished on this device. `day` moves the
 * start, so the same three do not come back every day. Null when a lesson was named that Learn does not have.
 */
export function quizReply(about: string, progress: LearnProgress, day: number): TutorReply | null {
  const named = about ? lessonNamed(about) : null;
  if (about && !named) return null;
  const asked = named ? questionOf(named) : null;
  const finished = ALL.filter((placed) => progress.done[placed.lesson.id] && placed !== named)
    .sort((a, b) => progress.done[a.lesson.id]!.localeCompare(progress.done[b.lesson.id]!))
    .flatMap((placed) => questionOf(placed) ?? []);
  const from = finished.length ? (Math.abs(Math.trunc(day)) * QUESTIONS) % finished.length : 0;
  const questions = [...(asked ? [asked] : []), ...finished.slice(from), ...finished.slice(0, from)].slice(0, QUESTIONS);
  if (questions.length > 0 && (asked || !named)) return quizAt(questions, 0);
  if (named) return plainReply([`The question in ${named.lesson.title} is answered on its picture.`, 'It is in the lesson.'], { label: 'Open the lesson', href: pageOf(named) }, ['Quiz me on what I have learned']);
  const start = firstOpen(progress);
  return lessonsLearned(progress) > 0
    ? plainReply(['The lessons you have finished have their questions on a picture.', 'Take one more, and Lyra can ask about it here.'], start ? startLink(start) : undefined)
    : plainReply(['You have not finished a lesson on this device yet.', 'A quiz asks about lessons you have done.'], start ? startLink(start) : undefined, ['What should I learn next?']);
}

/** Lessons that fit what is held and watched, each with the fact it fits. Only what was read can be a reason. */
function fitting(book: TutorBook | null): { id: string; why: string }[] {
  if (!book) return [];
  return [
    ...(book.past ? [{ id: RISK, why: `One share is ${book.past}% of your portfolio` }] : []),
    ...(book.rsi > 0 ? [{ id: 'rsi-in-plain-words', why: `RSI is on ${inWords(book.rsi)} ${book.rsi === 1 ? 'name' : 'names'} you watch` }] : []),
    ...(book.newSignal ? [{ id: 'the-track-record', why: 'A name you hold has a new signal' }] : []),
  ];
}

/**
 * Three unfinished lessons, each with its reason: those that fit what is held and watched, then the next ones in order.
 * `asked` false is a reader whose holdings were not looked at, as nobody is signed in.
 */
export function nextReply(progress: LearnProgress, book: TutorBook | null, asked: boolean): TutorReply {
  const open = ALL.filter(({ lesson }) => !progress.done[lesson.id]);
  const done = lessonsLearned(progress);
  if (open.length === 0) return plainReply([`You have finished all ${LESSON_COUNT} lessons.`, 'A quiz is a good way to keep them.'], { label: 'Open Learn', href: '/education' }, ['Quiz me on what I have learned']);
  const fits = fitting(book).flatMap(({ id, why }) => {
    const placed = open.find(({ lesson }) => lesson.id === id);
    return placed ? [{ placed, why }] : [];
  });
  const picks = [...fits];
  const lead = firstOpen(progress);
  const inOrder = [...open.filter((placed) => placed.track === lead?.track), ...open.filter((placed) => placed.track !== lead?.track)];
  for (const placed of inOrder) {
    if (picks.length >= ROWS) break;
    if (!picks.some((pick) => pick.placed === placed)) picks.push({ placed, why: `Lesson ${placed.n} in ${placed.track.title}` });
  }
  const count = capital(inWords(picks.length));
  const lessons = picks.length === 1 ? 'lesson' : 'lessons';
  const heading = fits.length === picks.length ? `${count} ${lessons} ${picks.length === 1 ? 'fits' : 'fit'} what you hold and watch.` : `${count} ${lessons} to take next.`;
  const notes = !asked ? ['Sign in and Lyra also looks at what you hold.'] : !book ? ['Lyra could not read your portfolio just now, so these are in order.'] : [];
  const rows = picks.map(({ placed, why }) => ({ title: placed.lesson.title, why, href: pageOf(placed) }));
  return {
    text: heading,
    said: said([heading, ...rows.map(({ title, why }, index) => `${index + 1}. ${title}: ${why}`), `${done} of ${LESSON_COUNT} lessons done on this device.`]),
    tutor: { kind: 'next', heading, rows, done, of: LESSON_COUNT, ...(book ? { readAt: book.readAt } : {}), notes },
    suggestions: [],
    link: startLink(picks[0]!.placed),
  };
}

const HOW_TO_NAME = ['Type a ticker Lyra scans, like this:', 'Trial NVDA with pretend money'];

/** A pretend trade filled in, or why there is none. `why` is the route's own reason, a sentence a line. */
export function trialReply(trial: TutorTrial | null, why: string[]): TutorReply {
  if (!trial) return plainReply([...(why.length ? why : ['Lyra has no name to try just now.']), ...HOW_TO_NAME]);
  return {
    text: `Practice trade in ${trial.symbol}`,
    said: said([`A practice trade in ${trial.symbol} (${trial.company}), filled in and not placed: ${trial.shares} ${trial.shares === 1 ? 'share' : 'shares'} at about ${trial.price}, ${trial.total} of pretend money (${trial.from}).`, 'Nothing is bought.']),
    tutor: { kind: 'trial', trial },
    suggestions: [],
  };
}

/** What the answer above was about, for "this": its lesson, and the company in it. */
export function lastTutored(cards: readonly (TutorCardData | undefined)[]): { lesson: string; symbol: string; quiz: Extract<TutorCardData, { kind: 'quiz' }> | null } {
  const card = [...cards].reverse().find((one) => one !== undefined);
  return {
    lesson: card?.kind === 'explain' ? card.lesson.title : card?.kind === 'quiz' ? card.questions[card.at]!.title : '',
    symbol: card?.kind === 'explain' ? (card.book.parts[0]?.symbol ?? '') : card?.kind === 'trial' ? card.trial.symbol : '',
    quiz: card?.kind === 'quiz' ? card : null,
  };
}
