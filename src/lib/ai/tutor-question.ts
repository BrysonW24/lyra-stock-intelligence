/**
 * The four things Ask does as a tutor, told from the reader's own words by code (learn-ai-v3.html): explain a lesson
 * with what they hold, quiz them, say what to learn next, and trial an idea with pretend money. It loads with Ask, so
 * it knows no lesson: tutor-answer.ts does.
 *
 * Narrow on purpose, as idea-question.ts is: a question missed goes where it went before. One taken by mistake would
 * answer something else.
 */
export type TutorAsk =
  /** `about` is the words that name a lesson. Empty: none was named. */
  | { kind: 'explain'; about: string }
  /** `last`: about the answer above ("Quiz me on this"), or its next question. */
  | { kind: 'quiz'; about: string; last?: 'same' | 'next' }
  | { kind: 'next' }
  /** `name` is the words that name a company. Empty: today's idea. `last`: the company in the answer above. */
  | { kind: 'trial'; name: string; last?: 'same' };

const POLITE = /^(?:(?:please|lyra|hey|hi|ok|okay|can you|could you|would you|will you)[\s,]+)+/i;
const plain = (text: string) => text.replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, ' ').trim().replace(/[\s?.!]+$/, '').replace(POLITE, '');

const EXPLAIN = /^(?:explain|show me|teach me)\s+(.+?)\s+(?:with|using|on)\s+(?:my (?:own )?(?:holdings|portfolio|shares|stocks)|what i (?:hold|own))$/i;
const QUIZ = /^(?:quiz|test) me(?:\s+on\s+(.+))?$/i;
const NEXT = /^(?:(?:what|which lesson) (?:should|can|could|do) i (?:learn|study|do|take) next|what(?:'s| is) my next lesson|which lesson is next)$/i;
const TRIAL = /^(?:trial|try|test)\s+(.+?)\s+with pretend money$/i;

const ANY_LESSON = /^(?:a|any|the|this|my) lesson$/i;
const ALL_LEARNED = /^(?:(?:what|everything|all) (?:i have|i've|i) (?:learned|learnt|done|finished)(?: so far)?|my lessons)$/i;
const THIS = /^(?:this|it|that|this lesson|that lesson)$/i;
const ANY_IDEA = /^(?:an|any|a new|one|some|today's|your) ideas?$/i;
const A_SIZE = /^(?:a|the|this|that) size$/i;

export function tutorAsked(message: string): TutorAsk | null {
  const asked = plain(message);
  const explain = EXPLAIN.exec(asked)?.[1];
  if (explain) return { kind: 'explain', about: ANY_LESSON.test(explain) ? '' : explain };
  const quiz = QUIZ.exec(asked);
  if (quiz) {
    const about = quiz[1] ?? '';
    if (THIS.test(about)) return { kind: 'quiz', about: '', last: 'same' };
    return { kind: 'quiz', about: ALL_LEARNED.test(about) ? '' : about };
  }
  if (/^next question$/i.test(asked)) return { kind: 'quiz', about: '', last: 'next' };
  if (NEXT.test(asked)) return { kind: 'next' };
  const name = TRIAL.exec(asked)?.[1];
  if (!name) return null;
  if (A_SIZE.test(name) || THIS.test(name)) return { kind: 'trial', name: '', last: 'same' };
  return { kind: 'trial', name: ANY_IDEA.test(name) ? '' : name };
}

/** One part of the portfolio: its share in percent and what it is worth, in the portfolio's own currency. */
export interface TutorPart {
  symbol: string;
  share: number;
  value: number;
}

/** What the tutor is told of a reader's holdings and watchlist, and nothing else of them (tutor-book.ts). */
export interface TutorBook {
  /** A row a name, the largest first. Empty with nothing held that Lyra can value. */
  parts: TutorPart[];
  /** Names held, those left out too: with one missing, nothing is called the biggest or the whole. */
  held: number;
  currency: string;
  /** What the shares leave out, the exchange rate used, and the day of the prices: a sentence each. */
  notes: string[];
  /** Why there are no parts though something is held. */
  unread?: string;
  /** The share of the biggest name, as it is said, when it is past the reader's size limit. Needs two names or more. */
  past?: string;
  /** Watched names Lyra has an RSI for. */
  rsi: number;
  /** A held name's signal is new in the last scan. */
  newSignal: boolean;
  /** When it was read. */
  readAt: string;
}

export interface TutorChoice {
  value: string;
  label: string;
  why: string;
}
export interface TutorQuestion {
  /** The lesson it belongs to, and its page. */
  id: string;
  title: string;
  href: string;
  line: string;
  answers: TutorChoice[];
  right: string;
}
export interface TutorTrial {
  symbol: string;
  company: string;
  shares: number;
  /** "US$388.00", and what the shares come to in whole money. */
  price: string;
  total: string;
  /** Whose price it is and its day. */
  from: string;
}

/** The card an answer is drawn as (TutorCard.tsx). A message keeps it, so a page left and opened again draws the same. */
export type TutorCardData =
  | { kind: 'explain'; heading: string; /** "your biggest holding". */ words: string; book: TutorBook; /** The fall to the exit, in percent. */ fall: number; loss: number; lesson: { id: string; title: string; href: string } }
  | { kind: 'quiz'; questions: TutorQuestion[]; at: number; /** The answer tapped. */ picked: string | null }
  | { kind: 'next'; heading: string; rows: { title: string; why: string; href: string }[]; done: number; of: number; /** When what is held and watched was read. Left out: neither was. */ readAt?: string; notes: string[] }
  | { kind: 'trial'; trial: TutorTrial };

export interface TutorReply {
  /** What is said where there is no card, and what a screen reader hears first where there is one. */
  text: string;
  /** The answer in words, which a follow-up sends. */
  said: string;
  tutor?: TutorCardData;
  suggestions: string[];
  link?: { label: string; href: string };
}

/** Whether an answer has a reader's own figures in it, so it goes to no model they have not chosen to share them with. */
export const quotesBook = (card: TutorCardData | undefined): boolean => card?.kind === 'explain' || (card?.kind === 'next' && card.readAt !== undefined);

/** A conversation without the turns that quote the reader's holdings, and without the questions they answered. */
export const withoutBookTurns = <T extends { tutor?: TutorCardData }>(turns: readonly T[]): T[] =>
  turns.filter((turn, at) => !quotesBook(turn.tutor) && !quotesBook(turns[at + 1]?.tutor));
