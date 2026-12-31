import { learnLinksFor } from '@/lib/ai/learn-links';
import { getModule, getModuleHref, topicNames } from '@/lib/education';
import { lessonLink, TRACKS, type Lesson, type Track } from '@/lib/lessons';
import type { WatchReason } from '@/lib/watch-reasons';

/**
 * Which lesson goes with what a screen is showing (learn-nudges-v3.html): the reading on a stock page, and the words
 * of an answer in Ask. Code matches them and no model picks a lesson. Where nothing fits there is no line.
 */
type Placed = { track: Track; lesson: Lesson };

const EVERY: readonly Placed[] = TRACKS.flatMap((track) => track.lessons.map((lesson) => ({ track, lesson })));

/** The lesson on a topic: the one named after it where there is one, else the first that names it as its own. */
function lessonOnTopic(topic: string): Placed | null {
  return EVERY.find(({ lesson }) => lesson.id === topic) ?? EVERY.find(({ lesson }) => lesson.topic === topic) ?? null;
}

export interface LessonNamed {
  title: string;
  href: string;
  topic?: string;
}

/** The lesson an address in Learn stands for: itself, or the lesson on that topic. Null for a topic with none. */
export function lessonAt(href: string): LessonNamed | null {
  const own = EVERY.find(({ track, lesson }) => lessonLink(track.id, lesson.id) === href);
  const topic = own ? undefined : EVERY.find(({ lesson }) => lesson.topic && getModuleHref(lesson.topic) === href)?.lesson.topic;
  const placed = own ?? (topic ? lessonOnTopic(topic) : null);
  return placed ? { title: placed.lesson.title, href: lessonLink(placed.track.id, placed.lesson.id), topic: placed.lesson.topic } : null;
}

/**
 * What the scan reads. An answer uses many everyday words that are also a lesson's, so only these count there. Any
 * lesson counts in the reader's own question.
 */
const READINGS: ReadonlySet<string> = new Set(['rsi', 'macd', 'macd-histogram', 'moving-averages', 'volume-confirmation', 'support-resistance', 'momentum-recovery']);
/** Enough to pass over the pages that have no lesson. */
const LOOKED_AT = 6;

/** The lesson under an answer: the first the question names, else the first reading the answer gives that has one. */
export function lessonFor(question: string, answer: string): LessonNamed | null {
  const named = (words: string): LessonNamed[] => learnLinksFor(words, LOOKED_AT).flatMap(({ href }) => lessonAt(href) ?? []);
  return named(question)[0] ?? named(answer).find(({ topic }) => topic !== undefined && READINGS.has(topic)) ?? null;
}

/** The topic behind each reason the scan gives, by the end or the start of the reason's long form (watch-reasons.ts). */
const REASON_TOPICS: ReadonlyArray<readonly [RegExp, string]> = [
  [/^Volume /, 'volume-confirmation'],
  [/ 60-day low$/, 'distance-from-low'],
  [/ 50-day average$/, 'moving-averages'],
];

/**
 * The row under a stock's reasons: a lesson on the first of the scan's own, or its topic page where no lesson is
 * written. Always the first, since a contract and an insider's purchase can take the other two places on the card.
 */
export function readingNudge(reasons: readonly WatchReason[]): { name: string; second: string; href: string } | null {
  const said = reasons[0]?.long;
  const topic = said ? REASON_TOPICS.find(([words]) => words.test(said))?.[1] : undefined;
  if (!topic) return null;
  const placed = lessonOnTopic(topic);
  if (placed) return { name: placed.lesson.title, second: `A ${placed.lesson.minutes}-minute lesson on the reading above`, href: lessonLink(placed.track.id, placed.lesson.id) };
  const page = getModule(topic);
  return page ? { name: topicNames(page.title).short, second: 'A page in Learn on the reading above', href: getModuleHref(topic) } : null;
}
