import { cacheGet, cacheSet } from '@/lib/cache';
import { keepSeconds } from '@/lib/market/daily-closes';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { cleanBars } from '@/lib/world/compute';
import { parseChart } from '@/lib/world/fetch';

/** Five years of an index's daily closes from Yahoo Finance, on its own exchange's days, or null when it cannot be read. */
export async function indexSeries(symbol: string): Promise<IndexSeries | null> {
  const key = `portfolio:index:${symbol}`;
  const kept = await cacheGet<IndexSeries>(key);
  if (kept) return kept;
  try {
    const res = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=5y&interval=1d`, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      cache: 'no-store',
      signal: AbortSignal.timeout(6_000),
    });
    const bars = res.ok ? parseChart(await res.json()) : null;
    if (!bars) return null;
    // One close a day: the source can send the open day twice, and its move was then measured from itself.
    const { days, closes } = cleanBars(bars);
    const series = { dates: days, closes };
    await cacheSet(key, series, keepSeconds(bars, Date.now() / 1000));
    return series;
  } catch {
    return null;
  }
}
