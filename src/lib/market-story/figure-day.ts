import { closeOn } from '@/lib/market-calendar';
import { dayLabel } from '@/lib/local-day';
import type { StorySnapshot } from './build-facts';
import { formatInZone } from './zone';

/** A market figure as the hourly snapshot names it. */
export type StoryFigure = 'sp500' | 'nasdaq' | 'dow' | 'vix' | 'yield_10y' | 'oil' | 'gold';

/**
 * When a figure is from, in words that follow it: the close it belongs to, or the time it last traded while its
 * session runs. The snapshot keeps a trading time for some figures only, so for the rest it is their day and no
 * close is claimed. With no day kept, all Lyra knows is when it read the figure, and it says so.
 */
export function figureWhen(snapshot: StorySnapshot, figure: StoryFigure, timeZone: string): string {
  const moving = movingAt(snapshot, figure);
  if (typeof moving === 'string') return `at ${formatInZone(moving, timeZone)}`;
  const day = snapshot.days?.[figure];
  if (!day) return `read ${formatInZone(snapshot.capturedAt, timeZone)}`;
  return moving === null ? `at the ${dayLabel(day)} close` : `on ${dayLabel(day)}`;
}

/** The time an unfinished figure last traded, null once it has closed, undefined when the snapshot cannot say which. */
function movingAt(snapshot: StorySnapshot, figure: StoryFigure): string | null | undefined {
  if (!snapshot.movingAt || figure === 'vix' || figure === 'yield_10y' || figure === 'oil') return undefined;
  return snapshot.movingAt[figure] ?? null;
}

function readIndices(snapshot: StorySnapshot) {
  return (
    [
      ['sp500', snapshot.sp500ChangePct],
      ['nasdaq', snapshot.nasdaqChangePct],
      ['dow', snapshot.dowChangePct],
    ] as const
  ).filter(([, change]) => change !== null);
}

/** The session the story's index figures are from, or null when they are from different days or do not say. */
export function figuresSession(snapshot: StorySnapshot | null): { date: string; closed?: boolean } | null {
  if (!snapshot || snapshot.source !== 'live') return null;
  const read = readIndices(snapshot);
  const days = new Set(read.map(([figure]) => snapshot.days?.[figure]));
  const [date] = [...days];
  if (days.size !== 1 || !date) return null;
  const moving = read.map(([figure]) => movingAt(snapshot, figure));
  if (moving.some((at) => at === undefined)) return { date };
  return { date, closed: moving.every((at) => at === null) };
}

/**
 * A report cannot explain a move already on the page when it was published. Use the displayed
 * session's cash close (including half-days), or the earliest unfinished index price in that line.
 * The snapshot may have been read days later. Mixed or undated indices have no shared cutoff.
 */
export function figureNewsThrough(now: Date, snapshot: StorySnapshot | null): Date | null {
  const session = figuresSession(snapshot);
  if (!snapshot || !session) return null;
  const prints = readIndices(snapshot)
    .map(([figure]) => Date.parse(snapshot.movingAt?.[figure] ?? ''))
    .filter(Number.isFinite);
  return new Date(Math.min(now.getTime(), closeOn(session.date).getTime(), ...prints));
}
