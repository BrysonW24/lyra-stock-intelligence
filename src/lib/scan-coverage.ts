import { demoDashboardData } from '@/lib/demo-data';
import { exchangeOf, nyParts } from '@/lib/market-calendar';
import { noScoreSentence, readUnscored, type NoScore } from '@/lib/no-score';
import type { LateName, ScannerRun, ScannerRunStatus, SignalRow } from '@/types/scanner';

/** The worker's v1 public-universe counts are one indivisible completed-run record. */
export function readScanCoverage(
  status: ScannerRunStatus,
  payload: Record<string, unknown> | null | undefined,
): NonNullable<ScannerRun['coverage']> | null {
  if (status !== 'success') return null;
  const raw = payload?.scan_coverage;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (record.version !== 1 || record.universe !== 'active_scan_tickers') return null;
  const [listed, scored, priceOnly] = [record.listed_count, record.scored_count, record.price_only_count];
  if (![listed, scored, priceOnly].every((count) => Number.isSafeInteger(count) && (count as number) >= 0)) return null;
  if ((scored as number) + (priceOnly as number) > (listed as number)) return null;
  return { listed: listed as number, scored: scored as number, priceOnly: priceOnly as number };
}

const HOUR = 3_600_000;
type SavedBars = { symbol: string; stock_signals?: readonly { candle_time: string; signal_score: number | null }[] | null };

/** The exchange's day of a US name's newest saved bar, of those that had closed by `closedBy`. */
function barDay(row: SavedBars, closedBy = Infinity): string | null {
  const at = row.stock_signals?.map((bar) => Date.parse(bar.candle_time)).find((time) => time + HOUR <= closedBy);
  return at === undefined ? null : nyParts(new Date(at)).date;
}

/**
 * Listed names the run held back or missed, and names whose newest scored bar is behind the rest: each once.
 * The next run saves one name at a time, so a bar that closed after this run finished is newer, not late. Such a name is
 * judged by its bar before that, which is the one this run could have saved, and is left out when that bar was not read.
 */
export function namesBehind(rows: readonly SavedBars[], missed: ReadonlySet<string>, tooNew: ReadonlySet<string>, completedAt: number): string[] {
  const read = rows.flatMap((row): { name: string; at: number | null }[] => {
    const name = row.symbol.trim().toUpperCase();
    if (missed.has(name)) return [{ name, at: null }];
    if (tooNew.has(name)) return [];
    const saved: NonNullable<SavedBars['stock_signals']> = Array.isArray(row.stock_signals) ? row.stock_signals : [];
    if (!saved.length || saved[0].signal_score == null) return [{ name, at: null }];
    const bar = saved.find((signal) => !(Date.parse(signal.candle_time) + HOUR > completedAt));
    // Only newer bars: this run has nothing to say about it.
    if (!bar) return [];
    const at = Date.parse(bar.candle_time);
    return [{ name, at: bar.signal_score != null && Number.isFinite(at) ? at : null }];
  });
  const newest = Math.max(...read.flatMap(({ at }) => (at === null ? [] : [at])));
  return read.filter(({ at }) => at !== newest).map(({ name }) => name);
}

/**
 * The US names with no new price, of those the hourly scan covers, worked out from the rows a page has already read. The
 * scan left the name behind, and `shown`, the rows the page draws, has no newer price for it either: most screens score
 * daily prices they read themselves (live-signals.ts), so a name late in the scan alone is not late on them. Stored data
 * counts the scan alone. Null when it is not known. Names scanned once a day, and Australian ones, are not counted.
 */
export function latePrices(
  run: { status: ScannerRunStatus; timeframe: string; finished_at: string | null; payload?: Record<string, unknown> | null } | null,
  tickers: readonly (SavedBars & { is_active?: boolean | null; scan_enabled?: boolean | null; scan_timeframe?: string | null })[],
  shown: readonly Pick<SignalRow, 'symbol' | 'scoredOn' | 'priceDay' | 'sample'>[],
): ScannerRun['late'] {
  const finished = Date.parse(run?.finished_at ?? '');
  const scored = run?.payload?.symbols_scanned;
  const unscored = run && readUnscored(run.status, run.payload);
  if (!run || run.timeframe !== '1h' || !Number.isFinite(finished) || !readScanCoverage(run.status, run.payload) || !unscored || !Array.isArray(scored) || !scored.length) return null;
  const rows = tickers.filter((row) => row.is_active !== false && row.scan_enabled !== false && (row.scan_timeframe || '1h') === '1h' && exchangeOf(row.symbol) === 'US');
  if (!rows.some((row) => row.stock_signals?.length)) return null;
  const tooNew = new Set(unscored.tooLittleData);
  const recorded = new Set([...scored.map((name) => String(name).trim().toUpperCase()), ...tooNew]);
  const missed = new Set([...unscored.other, ...rows.map((row) => row.symbol.trim().toUpperCase()).filter((name) => !recorded.has(name))]);
  const daily = shown.filter((row) => row.scoredOn === 'daily' && !row.sample && row.priceDay && exchangeOf(row.symbol) === 'US');
  // The scan's own newest day counts too: on the first visit after a quiet spell every daily price can still be yesterday's.
  // A bar the next scan has begun to save is not this one's.
  const newestDay = [...daily.map((row) => row.priceDay!), ...rows.flatMap((row) => barDay(row, finished) ?? [])].sort().at(-1);
  const read = new Set(daily.filter((row) => row.priceDay === newestDay).map((row) => row.symbol.trim().toUpperCase()));
  return { names: namesBehind(rows, missed, tooNew, finished).filter((name) => !read.has(name)), of: rows.length };
}

/** The names `latePrices` counted, each with the day of its last price: the page's own where it read one, else the scan's. */
export function lateNames(
  late: ScannerRun['late'],
  tickers: readonly (SavedBars & { company_name?: string | null })[],
  shown: readonly Pick<SignalRow, 'symbol' | 'scoredOn' | 'priceDay'>[],
): LateName[] {
  if (!late?.names.length) return [];
  const key = (symbol: string) => symbol.trim().toUpperCase();
  const rows = new Map(tickers.map((row) => [key(row.symbol), row]));
  const read = new Map(shown.map((row) => [key(row.symbol), row]));
  return late.names.map((symbol) => {
    const row = rows.get(symbol);
    const drawn = read.get(symbol);
    return { symbol, companyName: row?.company_name ?? symbol, priceDay: (drawn?.scoredOn === 'daily' ? drawn.priceDay : null) ?? (row ? barDay(row) : null) };
  });
}

/**
 * The one line under the Scan list count for an account: "All 99 scored on the last scan", or "97 of 99
 * scored on the last scan" when some were missed. Nothing when the counts are unavailable.
 */
export function scanCoverageLine(coverage: ScannerRun['coverage'] | null | undefined): string | null {
  if (!coverage || coverage.listed === 0) return null;
  return coverage.scored === coverage.listed
    ? `All ${coverage.listed} scored on the last scan`
    : `${coverage.scored} of ${coverage.listed} scored on the last scan`;
}

export function scanCoverageText(coverage: ScannerRun['coverage'] | null | undefined): string {
  if (!coverage) return 'Coverage counts are unavailable for the last completed scan.';
  return coverage.priceOnly > 0
    ? `Scored on the last completed scan: ${coverage.scored} of ${coverage.listed} listed names. Prices only: ${coverage.priceOnly}.`
    : `Scored on the last completed scan: ${coverage.scored} of ${coverage.listed} listed names.`;
}

/**
 * Two numbers people mistake for each other: how many names Lyra LISTS (it can read a price for each), and how
 * many of those it SCORES today. Both pages say which one they mean, from here (row 627).
 */
export function listedCount(): number {
  return demoDashboardData.tickers.filter((ticker) => ticker.isActive !== false).length;
}

/** "Lyra scores 9 of the 62 names it lists." - for a page that shows scores. */
export function scoredOfListed(scored: number, listed: number = listedCount()): string {
  return `Lyra scores ${scored} of the ${listed} names it lists.`;
}

/** "9 of the 62 names Lyra lists": the same count under a heading that already says these are scored. */
export function ofListed(scored: number, listed: number = listedCount()): string {
  return `${scored} of the ${listed} names Lyra lists`;
}

/** "62 of 62 listed names read." - for a page that counts the names it read a price for, not scores. */
export function pricesOfListed(read: number, listed: number): string {
  return `${read} of ${listed} listed names read.`;
}

/** What a button to a ticker page may promise: a score to open, none, or unknown because the scan was not read. */
export type TickerPageState = 'scanned' | 'not-scanned' | 'unread';

/**
 * The ticker page's own test for a name it can score: the scan carries the ticker and has not retired it. One with no
 * new price is carried too, though a price from days ago has no row: its page says so. Any
 * other name lands on a page with no score, so a screen draws "Open X" only for 'scanned'. The names retired by
 * hand are asked of isRetired() by the page, which is server code and so is kept out of this file.
 */
export function tickerPageState(
  symbol: string,
  scan: { signals: readonly { symbol: string }[]; late?: readonly { symbol: string }[]; retiredSymbols?: readonly string[]; unavailable?: boolean },
): TickerPageState {
  if (scan.unavailable === true) return 'unread';
  const ticker = symbol.trim().toUpperCase();
  const carried = [...scan.signals, ...(scan.late ?? [])].some((signal) => signal.symbol.toUpperCase() === ticker);
  return carried && !(scan.retiredSymbols?.includes(ticker) ?? false) ? 'scanned' : 'not-scanned';
}

/** What a screen says in the button's place, and only what is known: a name outside the scan may still have a price page. */
export function noTickerPageWords(symbol: string, state: Exclude<TickerPageState, 'scanned'>, noScore?: NoScore): string {
  if (state === 'unread') return `Data unavailable: Lyra could not read its scan, so it cannot say whether it scans ${symbol}.`;
  return noScore ? noScoreSentence(symbol, noScore) : `Lyra does not scan ${symbol} yet, so it has no score to open.`;
}
