/**
 * The lesson a pretend trade's result leads to, on "Did it pay?". Read on the server, because lessons.ts holds every
 * lesson's words and pictures and the page needs two titles: the browser gets only these rows. Which of the two a
 * trade gets is `lessonFor` (did-it-pay.ts), from what happened to it and never from whether it paid.
 */
import { lessonLink, namedLesson } from '@/lib/lessons';
import type { LessonKind } from '@/lib/trading/did-it-pay';

export interface LessonRow {
  /** The lesson's own headline: what it teaches, where its title ("Review") says little alone. */
  line: string;
  minutes: number;
  href: string;
}
/** A lesson that is no longer there is left out, and the page then draws no row for it. */
export type ResultLessons = Partial<Record<LessonKind, LessonRow>>;

/** By stable id, which is never reused or renamed. */
export const RESULT_LESSONS: Record<LessonKind, [track: string, id: string]> = {
  review: ['putting-it-together', 'review'],
  exit: ['putting-it-together', 'level-and-exit'],
};

function rowOf([track, id]: [string, string]): LessonRow | undefined {
  const lesson = namedLesson(track, id)?.lesson;
  const first = lesson?.cards.find((card) => card.kind === 'picture' || card.kind === 'idea');
  return lesson && first ? { line: first.line.replace(/\.$/, ''), minutes: lesson.minutes, href: lessonLink(track, id) } : undefined;
}

export function resultLessons(): ResultLessons {
  const [review, exit] = [rowOf(RESULT_LESSONS.review), rowOf(RESULT_LESSONS.exit)];
  return { ...(review ? { review } : {}), ...(exit ? { exit } : {}) };
}
