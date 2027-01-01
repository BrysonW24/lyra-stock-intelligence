/**
 * The figures behind the pictures on /story (market-story-v3.html): the session's own counts and group
 * averages for the pulse line and the bars, the 10-year yield with its last 30 days, and the price,
 * day's move and 30-day closes of the reader's names. Every one is a figure Lyra already holds: nothing
 * here is worked out to fill a gap, and no model writes any of it.
 */
import type { DatedClose } from '@/lib/live-signals';
import { lineSpanWords, sessionDayWords } from '@/lib/local-day';
import { moveSide } from '@/lib/updates/flat-band';
import type { SessionView } from '@/lib/updates/session-view';
import type { NameQuote } from '@/lib/updates/your-names';
import type { NewsShare } from './news-share';

/** The session the pulse line and the bars are drawn from: the same figures Updates draws. */
export interface StorySession extends Pick<SessionView, 'up' | 'down' | 'flat' | 'groups'> {
  /** The session's own day in New York, YYYY-MM-DD. */
  day: string;
  /** When the figures were worked out; null when that was not kept. */
  readAt: string | null;
}

/** The US 10-year yield as the hourly snapshot holds it, with its recorded closes. */
export interface StoryYield {
  /** The yield in percent: 4.31 is 4.31%. */
  level: number;
  /** The day's change in percent of the level; null when it was not read. */
  changePct: number | null;
  /** The figure's own trading day, YYYY-MM-DD; null when the snapshot does not say. */
  day: string | null;
  /** When Lyra read the figure. */
  readAt: string;
  /** Recorded closes of the last 30 days, oldest first. Under two is no line. */
  closes: number[];
  /** The first and last recorded day drawn; null with no line. */
  from: string | null;
  to: string | null;
}

export interface StoryPictures {
  session: StorySession | null;
  yield10y: StoryYield | null;
  /** The scan's price and day's move, by symbol, for the names a reader may hold or watch. */
  quotes: Record<string, NameQuote>;
  /** 30-day closes by symbol, for an account's names. A book kept on the device has none: its names never leave it. */
  lines: Record<string, DatedClose[]>;
  /** What the session's news was about. Absent when no day was counted; 'unreadable' when the database could not say. */
  news?: NewsShare | 'unreadable';
}

/** How many calendar days a small line on /story covers, as the card says ("30 days shown"). */
export const STORY_LINE_DAYS = 30;
const DAY_MS = 86_400_000;
const noon = (day: string): number => Date.parse(`${day}T12:00:00Z`);

/**
 * The closes of the 30 calendar days up to the newest recorded one, oldest first. `days` and `closes` run
 * side by side, oldest first. Null under two closes: one point is not a line.
 */
export function lastThirtyDays(days: readonly string[], closes: readonly number[]): { closes: number[]; from: string; to: string } | null {
  const points = days.flatMap((day, index) => {
    const close = closes[index];
    return /^\d{4}-\d{2}-\d{2}$/.test(day) && typeof close === 'number' && Number.isFinite(close) && close > 0 ? [{ day, close }] : [];
  });
  const last = points[points.length - 1];
  if (!last) return null;
  const kept = points.filter((point) => noon(last.day) - noon(point.day) <= STORY_LINE_DAYS * DAY_MS);
  const first = kept[0];
  if (!first || kept.length < 2) return null;
  return { closes: kept.map((point) => point.close), from: first.day, to: last.day };
}

/** Whether the yield has a line to draw. */
export const yieldHasLine = (yield10y: Pick<StoryYield, 'closes'>): boolean => yield10y.closes.length >= 2;

/**
 * The yield row's second line, in two parts. `moved` says which way it went and on which day ("Rose on
 * Wednesday"), or is empty when the change was not read. `span` says what the line covers: "30 days shown"
 * when the recorded closes reach back most of 30 days, the two days themselves when they do not, and null
 * with no line.
 */
export function yieldWords(yield10y: StoryYield, now: Date): { moved: string; span: string | null } {
  const side = yield10y.changePct === null || !Number.isFinite(yield10y.changePct) ? null : moveSide(yield10y.changePct);
  const word = side === null ? '' : side === 'up' ? 'Rose' : side === 'down' ? 'Fell' : 'Flat';
  const moved = word && yield10y.day ? `${word} on ${sessionDayWords(yield10y.day, now)}` : word;
  if (!yieldHasLine(yield10y) || !yield10y.from || !yield10y.to) return { moved, span: null };
  const days = Math.round((noon(yield10y.to) - noon(yield10y.from)) / DAY_MS);
  // Most of the 30 days: a line that starts a few days in (a holiday, a weekend) still shows 30 days.
  const span = days >= STORY_LINE_DAYS - 5 ? `${STORY_LINE_DAYS} days shown` : lineSpanWords(yield10y.from, yield10y.to);
  return { moved, span };
}

/** The yield as it is printed: "4.31%". */
export const yieldText = (level: number): string => `${level.toFixed(2)}%`;
