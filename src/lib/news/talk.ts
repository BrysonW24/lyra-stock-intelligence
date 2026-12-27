/**
 * The picture of how much a company is talked about (mockups/news-coverage-v3.html): its days and weeks as bars, their
 * scale, and which carry a count. Plain figures, so the browser may draw from them. The counting is in talk-days.ts.
 *
 * A day that was not read is never the same as a day with no stories, so it is null all the way to the screen.
 */
import { nextDay } from './story-days';

/** Each span in days, ending on the last day counted. A year is whole weeks, because it is drawn by the week. */
export const TALK_SPANS = { '1M': 30, '3M': 90, '1Y': 364 } as const;
export type TalkSpan = keyof typeof TALK_SPANS;

export const daysBefore = (day: string, by: number) => nextDay(day, -by);

export interface TalkDay {
  /** YYYY-MM-DD in New York. */
  day: string;
  /** Null for a day that was not read. */
  stories: number | null;
  /** Null until enough days before it are counted. */
  usual: number | null;
  unusual: boolean;
}

/** One bar of the picture: a day, or a week of them. */
export interface TalkBar {
  from: string;
  to: string;
  /** Null for a bar with a day that was not read: half a week's count would pass for a quiet week. */
  stories: number | null;
  /** An unusual day, or a week with one in it. */
  loud: boolean;
}

export const dayBars = (days: readonly TalkDay[]): TalkBar[] => days.map(({ day, stories, unusual }) => ({ from: day, to: day, stories, loud: unusual }));

/** Sevens that end on the last day, so the last week is always a whole one. Days left over at the start are dropped. */
export function weekBars(days: readonly TalkDay[]): TalkBar[] {
  const bars: TalkBar[] = [];
  for (let end = days.length; end >= 7; end -= 7) {
    const week = days.slice(end - 7, end);
    const whole = week.every(({ stories }) => stories !== null);
    bars.unshift({ from: week[0]!.day, to: week[6]!.day, stories: whole ? week.reduce((sum, { stories }) => sum + (stories ?? 0), 0) : null, loud: week.some(({ unusual }) => unusual) });
  }
  return bars;
}

const BAR_STEPS = [1, 2, 3, 4, 5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000];

/** Three gridlines from nought, with room over the tallest bar for its count: 20, 10 and 0 under a top of 30. */
export function barScale(most: number): { marks: number[]; top: number } {
  const step = BAR_STEPS.find((size) => most <= size * 2.4) ?? Math.ceil(most / 2.4);
  return { marks: [step * 2, step, 0], top: step * 3 };
}

/** The place in `stops` nearest to a bar, for a tap: the later one of two as near. */
export function nearestStop(stops: readonly number[], bar: number): number {
  let found = 0;
  stops.forEach((stop, place) => {
    if (Math.abs(stop - bar) <= Math.abs(stops[found]! - bar)) found = place;
  });
  return found;
}

/**
 * The loud bars whose count is printed over them, by place: the tallest first, and none so near another that the two
 * would sit on each other. The picked bar has its own label, so it always keeps its room. `apart` is in percent of the width.
 */
export function countedBars(bars: readonly TalkBar[], picked: number | null, apart = 8): number[] {
  const at = (place: number) => ((place + 0.5) / bars.length) * 100;
  const kept = picked === null ? [] : [picked];
  const loud = bars.flatMap((bar, place) => (bar.loud && bar.stories !== null && place !== picked ? [place] : []));
  for (const place of loud.sort((a, b) => bars[b]!.stories! - bars[a]!.stories! || b - a)) if (kept.every((other) => Math.abs(at(other) - at(place)) >= apart)) kept.push(place);
  return kept.filter((place) => place !== picked).sort((a, b) => a - b);
}
