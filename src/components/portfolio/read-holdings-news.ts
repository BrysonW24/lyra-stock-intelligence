import { tradingCurrency } from '@/lib/fx';
import { daysAsked, readTopStories, TALK_WAIT_MS, yesterdayInNewYork } from '@/lib/news/read-talk';
import { readDayCounts } from '@/lib/news/read-usual-days';
import { daysBefore } from '@/lib/news/talk';
import { lastCounted, talkDays } from '@/lib/news/talk-days';
import { USUAL_OVER_DAYS } from '@/lib/news/usual-days';

/** One holding's day: its count, its usual, and the newest headline of that day where Lyra holds one. */
export interface HoldingNews {
  symbol: string;
  stories: number;
  usual: number | null;
  /** "Corvane opens a second plant · Market Lantern". */
  top: string | null;
}

export interface HoldingsNews {
  /** The last day counted for any of them, in New York. A holding counted only to an earlier day is not in `rows`. */
  day: string;
  /** The day is the last one over in New York. */
  fresh: boolean;
  /** Furthest above their own usual first. */
  rows: HoldingNews[];
  /** US names with no count for that day, and names listed where no source is read. */
  uncounted: Array<{ symbol: string; why: 'asx' | 'not-us' | 'not-read' }>;
}

/** A count older than this many days is not shown as the news of a portfolio. */
const STALE_AFTER_DAYS = 3;

async function read(symbols: readonly string[], now: Date): Promise<HoldingsNews | null> {
  const names = [...new Set(symbols.map((symbol) => symbol.toUpperCase()))];
  const us = names.filter((name) => tradingCurrency(name) === 'USD');
  const yesterday = yesterdayInNewYork(now);
  const answer = await readDayCounts(us, daysAsked(USUAL_OVER_DAYS + STALE_AFTER_DAYS), now);
  if (answer.status !== 'read') return null;
  const { counts } = answer;
  const day = [...counts.values()].flatMap((saved) => lastCounted(saved) ?? []).sort().at(-1);
  if (!day || day < daysBefore(yesterday, STALE_AFTER_DAYS)) return null;
  const counted = us.flatMap((symbol) => {
    const [last] = talkDays(counts.get(symbol)!, day, day);
    return last && last.stories !== null ? [{ symbol, stories: last.stories, usual: last.usual }] : [];
  });
  const top = await readTopStories(counted.filter(({ stories }) => stories > 0).map(({ symbol }) => symbol), day);
  const times = ({ stories, usual }: { stories: number; usual: number | null }) => stories / Math.max(1, usual ?? 1);
  return {
    day,
    fresh: day === yesterday,
    rows: counted.sort((a, b) => times(b) - times(a) || b.stories - a.stories || a.symbol.localeCompare(b.symbol))
      .map((row) => ({ ...row, top: top.has(row.symbol) ? `${top.get(row.symbol)!.headline} · ${top.get(row.symbol)!.source}` : null })),
    uncounted: names.filter((name) => !counted.some(({ symbol }) => symbol === name)).map((symbol) => ({ symbol, why: tradingCurrency(symbol) === 'AUD' ? 'asx' : tradingCurrency(symbol) === null ? 'not-us' : 'not-read' })),
  };
}

/**
 * How much each holding was in the news on the last day counted. Read before the page is drawn, so nothing moves; a slow
 * answer is given up, never waited for. Null when nothing is counted, and the card is then left out.
 */
export async function readHoldingsNews(symbols: readonly string[], now = new Date(), waitMs = TALK_WAIT_MS): Promise<HoldingsNews | null> {
  if (symbols.length === 0) return null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), waitMs); });
  const answer = await Promise.race([read(symbols, now).catch(() => null), late]);
  clearTimeout(timer);
  return answer;
}
