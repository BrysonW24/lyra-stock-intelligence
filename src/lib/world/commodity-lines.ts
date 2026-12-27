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
export async function readCommodityLines(nowMs: number = Date.now(), fetchImpl?: typeof fetch, url?: string, key?: string): Promise<Record<string, ClosesLine>> {
  const futures = recordedCommodityFutures();
  if (futures.length === 0) return {};
  // Left undefined, the reader falls back to its own defaults: the app's fetch and its configured database.
  const read = await readRecordedCloses(futures.map((future) => future.symbol), nowMs, fetchImpl, url, key, LINE_WINDOW_DAYS);
  if (read.status !== 'ok') return {};
  const lines: Record<string, ClosesLine> = {};
  for (const { name, symbol } of futures) {
    const stored = read.series.get(symbol);
    const line = stored && cleanBars(stored.bars);
    if (line && line.closes.length > 1) lines[name] = { days: line.days, closes: line.closes };
  }
  return lines;
}
