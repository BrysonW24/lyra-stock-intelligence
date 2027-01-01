import { cache } from 'react';
import { doingViews, finished, indexFor, placeAt, type Closes, type DoingView } from '@/components/tickers/how-it-is-doing';
import { numberDots, type NumberedDots } from '@/components/tickers/numbered-dots';
import type { NewItem } from '@/components/tickers/what-is-new';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { readDailyCloses } from '@/lib/market/daily-closes';
import { rangeStart } from '@/lib/price-range';

export interface Doing {
  own: Closes;
  indexName: string;
  /** Its market's index. Null when there is none to set it beside, or it did not come back. */
  market: Closes | null;
  /** Every span its closes cover, shortest first. Empty for a stock listed under a month ago. */
  views: DoingView[];
}

/**
 * One stock's daily closes and its market's index, read once a page: How it is doing draws them, and What is new
 * numbers its rows from them. The five-year read is asked for because a one-year read starts a day after the day a
 * year is measured from. Null when the stock's own closes did not come back.
 */
export const readDoing = cache(async (symbol: string): Promise<Doing | null> => {
  const index = indexFor(symbol);
  const [own, market] = await Promise.all([
    readDailyCloses(symbol, '5y').catch(() => null),
    index ? readDailyCloses(index.symbol, '5y').catch(() => null) : null,
  ]);
  return own ? { own, indexName: index?.name ?? '', market, views: doingViews(symbol, own, index?.name ?? '', market) } : null;
});

/**
 * The closes from the day the price card's year is measured from, up to the first one it was given: its one-year read
 * starts a day too late. From the same read as How it is doing, so both years start on one close. None when that did
 * not come back, or when the two reads differ on the day they share, as they do just after a share split.
 */
export async function closesBefore(symbol: string, given: DailyPriceSeries): Promise<DailyPriceSeries['points']> {
  const first = given.points[0];
  const newest = given.points.at(-1);
  if (!first || !newest) return [];
  const start = rangeStart(newest.date, '1Y');
  if (first.date <= start) return [];
  const doing = await readDoing(symbol).catch(() => null);
  if (!doing) return [];
  const { dates, closes } = finished(doing.own);
  const from = placeAt(dates, start);
  const shared = dates.indexOf(first.date);
  if (from < 0 || shared < 0 || Math.abs(closes[shared]! / first.value - 1) > 0.005) return [];
  return dates.slice(from, shared).map((date, at) => ({ date, value: closes[from + at]! })).filter(({ value }) => value > 0);
}

/** The dots on the line and the number each row starts with. Both cards ask this of the same two reads, so they always match. */
export function dotsFor(symbol: string, doing: Doing | null, items: readonly NewItem[]): NumberedDots {
  return doing ? numberDots(items, doing.views[doing.views.length - 1], doing.own, symbol) : { dots: [], rows: {} };
}
