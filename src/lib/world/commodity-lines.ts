/**
 * The lines Commodities draws: each recorded future's closes over the last six months, from Lyra's own record of
 * each session (table world_sessions). Nothing here asks a live source, and nothing is filled in. A price needs no
 * line to be shown, so a read that did not answer gives none and the page keeps its prices.
 */
import { recordedCommodityFutures } from './commodity-prices';
import { cleanBars } from './compute';
import type { ClosesLine } from './line-span';
import { readRecordedCloses } from './stored';

/** Six months of calendar days, about 131 sessions. One read returns at most 1,000 rows, so it holds seven futures. */
export const LINE_WINDOW_DAYS = 183;

/** Keyed by the material's name in content/commodities.jsonl. A material with fewer than two recorded closes has no key. */
export async function readCommodityLines(nowMs?: number, fetchImpl?: typeof fetch, url?: string, key?: string): Promise<Record<string, ClosesLine>> {
  const futures = recordedCommodityFutures();
  if (futures.length === 0) return {};
  // An explicit replay needs the same observation cutoff and local session rule as its price.
  const symbols = futures.map((future) => future.symbol);
  const read = nowMs === undefined
    ? await readRecordedCloses(symbols, undefined, fetchImpl, url, key, LINE_WINDOW_DAYS)
    : await readRecordedCloses(symbols, nowMs, fetchImpl, url, key, LINE_WINDOW_DAYS, new Date(nowMs).toISOString().slice(0, 10), 'exact');
  if (read.status !== 'ok') return {};
  const lines: Record<string, ClosesLine> = {};
  for (const { name, symbol } of futures) {
    const stored = read.series.get(symbol);
    const line = stored && cleanBars(stored.bars);
    if (line && line.closes.length > 1) lines[name] = { days: line.days, closes: line.closes };
  }
  return lines;
}
