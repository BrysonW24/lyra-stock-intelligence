/**
 * Server-side real signal brain. Computes the deterministic momentum-recovery_v1
 * signal from REAL daily OHLCV (Yahoo - the same source the Python worker uses via
 * yfinance) so the signal panels agree with the live TradingView chart.
 *
 * This is a faithful TS port of workers/stock_scanner/{indicators,signal_engine}.py:
 * Wilder RSI(14), MACD(12,26,9), SMA 20/50/200, the weighted score, status thresholds
 * (strong >= 75, watchlist >= 60), action/lifecycle states, and the structured
 * explanation. It runs server-side only (data layer / middleware), so the frontend
 * still never recomputes - it renders backend-owned truth, just like the Supabase path.
 *
 * Fails soft: any fetch/parse error per symbol keeps that symbol's demo signal.
 */

import type {
  ActionState,
  LifecycleState,
  ScoreBreakdown,
  SignalExplanation,
  SignalRow,
  SignalStatus,
} from '@/types/scanner';
import { computeLyraScore, SCORE_RULES, SCORE_RULES_VERSION, scoreRules, type ScoreInputs } from '@/lib/score-model';
import { chartAddress } from '@/lib/market/chart-address';
import { answersForAnotherCompany } from '@/lib/market/same-company';
import { savedScores, SHARED_DAYS, type SavedScores } from '@/lib/market/saved-scores';
import { settledChange, settledPrice } from '@/lib/market/settled-price';
import { isRetired } from '@/lib/retired-symbols';
import { macdStateOf, plainReadOf, trendStateOf } from '@/lib/engine-read';
import { STRONG_SCORE, WATCH_SCORE } from '@/lib/score-bands';
import { PRICE_HISTORY_DAYS } from '@/lib/price-range';
import { adjacentSessions, clockOn, closeOf as closeOfDay, exchangeOf, isTradingDayOn, tradingDaysSkipped } from '@/lib/market-calendar';

// One source for the two lines: the wording on every screen is built from the same constants (board row 516, C5).
const ALERT_THRESHOLD = STRONG_SCORE;
const WATCHLIST_THRESHOLD = WATCH_SCORE;
const CHANGE_THRESHOLD = 8;

export interface DailyPriceSeries {
  currency: string;
  points: { date: string; value: number }[];
}

export interface DashboardPriceHistory {
  symbol: string;
  receive: (series: DailyPriceSeries) => void;
}

interface Ohlcv {
  currency?: string;
  close: number[];
  high: number[];
  low: number[];
  volume: number[];
  /** Epoch seconds Yahoo stamps each bar with (NaN where it sent none) - same length as `close`. */
  time: number[];
  /** The regular trading session Yahoo calls current, in epoch seconds, or null when it did not say. */
  period: { start: number; end: number } | null;
  /** The exchange's own time zone (Yahoo's exchangeTimezoneName), or null when it did not say. */
  zone: string | null;
  /** When Yahoo answered, as ISO. A cached answer keeps its original time. */
  readAt: string;
  /**
   * Stamp of a newest bar Yahoo sent with no readable close (and no closing print to stand in for it),
   * so the series ends at the day before. Null or absent when the newest bar was read (row 629).
   */
  unreadStamp?: number | null;
  /** When the company first traded, in epoch seconds, or null when Yahoo did not say. */
  firstTrade?: number | null;
}

interface Snap {
  close: number;
  rsi14: number;
  rsiD1: number;
  rsiD2: number;
  macd: number;
  macdSignal: number;
  hist: number;
  histD1: number;
  histD2: number;
  volume: number;
  sma20: number | null;
  sma50: number | null;
  sma200: number | null;
  volumeRatio: number | null;
  distFrom60Low: number | null;
  priceVsSma20: number | null;
  priceVsSma50: number | null;
  priceVsSma200: number | null;
}

// ---- Yahoo fetch -----------------------------------------------------------

/** How long one symbol's price history may take. A healthy call is well under a second. */
const YAHOO_TIMEOUT_MS = 8_000;

/**
 * The exchange's time zone from the symbol alone, for when Yahoo does not name one: .AX is the ASX
 * (Sydney); every other name this app scans trades in New York.
 */
export function exchangeZoneFor(symbol: string): string {
  return symbol.toUpperCase().endsWith('.AX') ? 'Australia/Sydney' : 'America/New_York';
}

/**
 * The newest bar's close. For some hours after a session ends Yahoo sends that day's bar with its high,
 * low and volume but `close: null`, and carries the closing print only in `meta.regularMarketPrice`.
 * Dropping the bar sent the screen back a whole session and called it the latest close (row 629: NVDA
 * read $125.57 / 23 one hour and $132.82 / 60 the next). The print stands in for the close only when it
 * was made inside that bar's own session (at or after the bar's stamp, its open) and lies within the
 * bar's own high-low range; otherwise the bar stays unread, as before.
 */
export function settledClose(
  result: { timestamp?: Array<number | null>; meta?: { regularMarketPrice?: number; regularMarketTime?: number } } | undefined,
  q: Record<string, (number | null)[]>,
  index: number,
): number | null {
  if (index < 0) return null;
  const close = q.close?.[index];
  if (close != null) return close;
  const price = result?.meta?.regularMarketPrice;
  const printed = result?.meta?.regularMarketTime;
  const stamp = result?.timestamp?.[index];
  const high = q.high?.[index];
  const low = q.low?.[index];
  if (typeof price !== 'number' || !Number.isFinite(price) || price <= 0) return null;
  // Same session: printed at or after the bar's open, and less than a day after it.
  if (typeof printed !== 'number' || typeof stamp !== 'number' || printed < stamp || printed >= stamp + 86_400) return null;
  // Yahoo's high and low carry float noise (125.08000183 for a 125.08 low): allow a hair either side.
  const slack = price * 0.001;
  if (high == null || low == null || price > high + slack || price < low - slack) return null;
  return price;
}

/** A cached price answer older than this is not read: its own cache lasts 10 minutes, so it has outlived it. */
const CACHE_STALE_MS = 15 * 60_000;

/** Second asks that may fail while one list is read before the rest of it stands on what it has. */
const SECOND_ASK_MISSES = 3;

/** The longest one list waits on second asks in all, from its first. A source that answers slowly never fails, so misses alone cannot stop it. */
const SECOND_ASK_MS = 8_000;

/**
 * The longest one list waits on the price source in all. Eight names are read at a time and each may take eight
 * seconds, so with no limit on the list a source that hung held every page for over a minute (31 Dec).
 */
const LIST_MS = 12_000;

/** Past that, each name left still gets this long: enough for an answer already in the cache, not for the source. */
const CACHE_ONLY_MS = 400;

/** Shared by the names of one list, so a price source that hangs costs the page one timeout and not one per name. */
interface ListAsks {
  missed: number;
  /** When the list stops waiting on the source. */
  by: number;
  /** When the list stops asking again. Set by its first second ask. */
  until?: number;
}

/**
 * Whether the exchange has finished a session since `readAtMs`: then an answer from that moment is missing a day,
 * or holds its last bar half formed. A session counts once its close has settled, as in `lastBarIsFinal`.
 */
function sessionFinishedSince(symbol: string, readAtMs: number, nowMs: number): boolean {
  const exchange = exchangeOf(symbol);
  const settle = (exchange === 'ASX' ? ASX_SETTLE_SECONDS : SETTLE_SECONDS) * 1000;
  const cursor = new Date(`${clockOn(new Date(nowMs), exchange).date}T00:00:00Z`);
  // No exchange here shuts for ten days, so the newest finished session is always inside them.
  for (let back = 0; back < 10; back++, cursor.setUTCDate(cursor.getUTCDate() - 1)) {
    const day = cursor.toISOString().slice(0, 10);
    if (!isTradingDayOn(day, exchange)) continue;
    const settled = closeOfDay(day, exchange).getTime() + settle;
    if (settled <= nowMs) return readAtMs < settled;
  }
  return false;
}

/**
 * Next serves an expired cache entry once, while it fetches a fresh one behind it, so after a quiet stretch
 * (a weekend) the first reader got Thursday's bars on a Sunday and every later one got Friday's (walk fault 8,
 * 20 Dec). On 31 Dec Solo's Home still gave its first reader the 24 Dec close, because only Updates asked again.
 *
 * So an answer that has outlived its cache is asked for again, past the cache, when a session has finished since
 * it was read. That is once per close at most, so an ordinary quiet spell still never makes ~63 names wait on
 * fresh reads. `askAgain` callers ask again whatever was missed: `buildLiveSession` (Solo's Updates facts and the
 * probe that names the session), and a stock set against its industry, which reads one industry's names on the
 * stock's own page (`recentCloses` with `askAgain`).
 *
 * If the second ask fails, the old answer stands, dated by its own `readAt`. A list passes `asks`: after a few
 * failures, or `SECOND_ASK_MS` after its first second ask, the rest of its names are not asked for again.
 */
async function fetchOhlcv(symbol: string, { askAgain = false, asks, least }: { askAgain?: boolean; asks?: ListAsks; least?: number } = {}): Promise<Ohlcv | null> {
  const cached = await readOhlcv(symbol, { next: { revalidate: 600 } }, asks && Math.min(YAHOO_TIMEOUT_MS, Math.max(CACHE_ONLY_MS, asks.by - Date.now())), least);
  if (!cached || (asks && asks.missed >= SECOND_ASK_MISSES)) return cached;
  const now = Date.now();
  const readAt = Date.parse(cached.readAt);
  if (now - readAt <= CACHE_STALE_MS || !(askAgain || sessionFinishedSince(symbol, readAt, now))) return cached;
  const until = asks ? (asks.until ??= Math.min(now + SECOND_ASK_MS, asks.by)) : now + YAHOO_TIMEOUT_MS;
  if (now >= until) return cached;
  const fresh = await readOhlcv(symbol, { cache: 'no-store' }, Math.min(YAHOO_TIMEOUT_MS, until - now), least);
  if (!fresh && asks) asks.missed += 1;
  return fresh ?? cached;
}

/** Fewer closes than this and a name has no score. */
const CLOSES_TO_SCORE = 35;

/** Null when the read failed or sent fewer than `least` closes. */
async function readOhlcv(symbol: string, caching: Pick<RequestInit, 'cache'> & { next?: { revalidate: number } }, timeoutMs: number = YAHOO_TIMEOUT_MS, least: number = CLOSES_TO_SCORE): Promise<Ohlcv | null> {
  try {
    const url = chartAddress(symbol, 'range=1y&interval=1d');
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      // Cache per symbol for 10 min so a page load never fans out fresh calls.
      ...caching,
      // A price source that hangs must not hang the page - or the chat route, which loads this
      // before it asks a model and has 60 seconds in all. Past the deadline the name is treated
      // as unavailable, exactly like any other failed fetch.
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      chart?: {
        result?: Array<{
          timestamp?: Array<number | null>;
          meta?: {
            longName?: string;
            shortName?: string;
            exchangeTimezoneName?: string;
            currency?: string;
            currentTradingPeriod?: { regular?: { start?: number; end?: number } };
            regularMarketPrice?: number;
            regularMarketTime?: number;
            firstTradeDate?: number | null;
          };
          indicators?: { quote?: Array<Record<string, (number | null)[]>> };
        }>;
      };
    };
    const result = json?.chart?.result?.[0];
    const q = result?.indicators?.quote?.[0];
    if (!q) return null;
    // The hourly job's own check: a ticker reused by another company has no price here, exactly like a failed read.
    if (await answersForAnotherCompany(symbol, result?.meta)) return null;

    const close: number[] = [];
    const high: number[] = [];
    const low: number[] = [];
    const volume: number[] = [];
    const time: number[] = [];
    const zoneName = result?.meta?.exchangeTimezoneName;
    const zone = typeof zoneName === 'string' && validZone(zoneName) ? zoneName : exchangeZoneFor(symbol);
    const n = q.close?.length ?? 0;
    const lastClose = settledClose(result, q, n - 1);
    for (let i = 0; i < n; i++) {
      const c = i === n - 1 ? lastClose : q.close[i];
      const h = q.high?.[i];
      const l = q.low?.[i];
      const v = q.volume?.[i];
      // Yahoo includes null candles (holidays); drop any row without a close.
      if (c == null || h == null || l == null) continue;
      const sent = result?.timestamp?.[i];
      const stamp = typeof sent === 'number' && Number.isFinite(sent) ? sent : Number.NaN;
      // Yahoo can send the open day twice: its bar, then its latest trade as a bar of its own. The later one is the
      // day. Kept as two, the day's move was measured from itself and read 0.0%.
      const again = sameDay(time.at(-1), stamp, zone);
      const at = again ? time.length - 1 : time.length;
      close[at] = c;
      // One trade is not the whole day: the day keeps its widest range and its largest volume.
      high[at] = again ? Math.max(high[at]!, h) : h;
      low[at] = again ? Math.min(low[at]!, l) : l;
      volume[at] = again ? Math.max(volume[at]!, v ?? 0) : (v ?? 0);
      time[at] = stamp;
    }
    const regular = result?.meta?.currentTradingPeriod?.regular;
    const period =
      typeof regular?.start === 'number' && typeof regular?.end === 'number' && regular.end > regular.start
        ? { start: regular.start, end: regular.end }
        : null;
    const answered = Date.parse(res.headers?.get('date') ?? '');
    const readAt = new Date(Number.isFinite(answered) ? answered : Date.now()).toISOString();
    const lastSent = result?.timestamp?.[n - 1];
    // An empty bar for a day that has already been read is not a newer day.
    const newestStamp = typeof lastSent === 'number' && sameDay(time.at(-1), lastSent, zone) ? null : lastSent;
    const unreadStamp = n > 0 && lastClose == null && typeof newestStamp === 'number' && Number.isFinite(newestStamp) ? newestStamp : null;
    return close.length >= least ? { close, high, low, volume, time, period, zone, readAt, unreadStamp, firstTrade: result?.meta?.firstTradeDate ?? null, currency: result?.meta?.currency } : null;
  } catch {
    return null;
  }
}

// ---- Indicator math (ports of indicators.py) -------------------------------

export function ema(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  out[0] = values[0];
  for (let i = 1; i < values.length; i++) out[i] = values[i] * k + out[i - 1] * (1 - k);
  return out;
}

/** Wilder's RSI (RMA smoothing) - matches TradingView + the `ta` library. */
export function wilderRsi(close: number[], period = 14): number[] {
  const out = new Array<number>(close.length).fill(NaN);
  if (close.length <= period) return out;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i <= period; i++) {
    const ch = close[i] - close[i - 1];
    if (ch >= 0) gain += ch;
    else loss -= ch;
  }
  gain /= period;
  loss /= period;
  out[period] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  for (let i = period + 1; i < close.length; i++) {
    const ch = close[i] - close[i - 1];
    gain = (gain * (period - 1) + Math.max(ch, 0)) / period;
    loss = (loss * (period - 1) + Math.max(-ch, 0)) / period;
    out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
  }
  return out;
}

export function smaAt(values: number[], period: number, i: number): number | null {
  if (i + 1 < period) return null;
  let s = 0;
  for (let k = i - period + 1; k <= i; k++) s += values[k];
  return s / period;
}

export function minLowAt(low: number[], period: number, i: number): number | null {
  if (i + 1 < period) return null;
  let m = Infinity;
  for (let k = i - period + 1; k <= i; k++) m = Math.min(m, low[k]);
  return m;
}

export function pctRatio(value: number, base: number | null): number | null {
  if (base == null || base === 0) return null;
  return ((value - base) / base) * 100;
}

/** The bars as they are scored. The price on screen and the day's move stay as the source sent them. */
const settledBars = (ohlcv: Ohlcv): Ohlcv => ({ ...ohlcv, close: ohlcv.close.map(settledPrice), low: ohlcv.low.map(settledPrice) });

/** RSI(14) and MACD(12,26,9) at every bar, as every read below scores from them. */
function indicatorsOf(close: number[]) {
  const ema12 = ema(close, 12);
  const ema26 = ema(close, 26);
  const macdLine = close.map((_, i) => ema12[i] - ema26[i]);
  const signal = ema(macdLine, 9);
  return { rsi: wilderRsi(close, 14), macdLine, signal, hist: macdLine.map((_, i) => macdLine[i] - signal[i]) };
}

function buildSnap(ohlcv: Ohlcv, rsi: number[], macdLine: number[], signal: number[], hist: number[], i: number): Snap | null {
  if (i < 2) return null;
  const { close, low, volume } = ohlcv;
  if (![rsi[i], rsi[i - 1], rsi[i - 2], macdLine[i], signal[i], hist[i], hist[i - 1], hist[i - 2]].every(Number.isFinite)) {
    return null;
  }
  const sma20 = smaAt(close, 20, i);
  const sma50 = smaAt(close, 50, i);
  const sma200 = smaAt(close, 200, i);
  const volSma20 = smaAt(volume, 20, i);
  const low60 = minLowAt(low, 60, i);
  return {
    close: close[i],
    rsi14: rsi[i],
    rsiD1: settledChange(rsi[i] - rsi[i - 1]),
    rsiD2: settledChange(rsi[i] - rsi[i - 2]),
    macd: macdLine[i],
    macdSignal: signal[i],
    hist: hist[i],
    histD1: settledChange(hist[i] - hist[i - 1]),
    histD2: settledChange(hist[i] - hist[i - 2]),
    volume: volume[i],
    sma20,
    sma50,
    sma200,
    volumeRatio: volSma20 && volSma20 > 0 ? volume[i] / volSma20 : null,
    distFrom60Low: pctRatio(close[i], low60),
    priceVsSma20: pctRatio(close[i], sma20),
    priceVsSma50: pctRatio(close[i], sma50),
    priceVsSma200: pctRatio(close[i], sma200),
  };
}

// ---- Scoring + states (ports of signal_engine.py) --------------------------

function scoreInputs(s: Snap, prev: Snap | null): ScoreInputs {
  return {
    rsi14: s.rsi14,
    rsiD1: s.rsiD1,
    rsiD2: s.rsiD2,
    macd: s.macd,
    macdSignal: s.macdSignal,
    hist: s.hist,
    histD1: s.histD1,
    histD2: s.histD2,
    close: s.close,
    sma20: s.sma20,
    sma50: s.sma50,
    sma200: s.sma200,
    distFrom60Low: s.distFrom60Low,
    volumeRatio: s.volumeRatio,
    volume: s.volume,
    prevVolume: prev ? prev.volume : null,
  };
}

function scoreSnap(s: Snap, prev: Snap | null): ScoreBreakdown & { final: number } {
  // One canonical TS scorer now lives in src/lib/score-model.ts (guarded against Python drift
  // by contracts/score-golden-vectors.json). This used to be a hand-inlined third copy of the
  // weights; it delegates so a weight can only be edited in one place.
  const c = computeLyraScore(scoreInputs(s, prev));
  return {
    final: c.final,
    rsiScore: c.rsiScore,
    macdScore: c.macdScore,
    priceLocationScore: c.priceLocationScore,
    trendScore: c.trendScore,
    volumeScore: c.volumeScore,
  };
}

const NO_PARTS: ScoreBreakdown = { rsiScore: null, macdScore: null, priceLocationScore: null, trendScore: null, volumeScore: null };

/**
 * A day's score as the screens show it: the saved one where the day was saved. When that is not what the day's figures
 * give now, which part of it moved was not kept, so its parts are empty and never guessed.
 */
function shownScore(worked: ReturnType<typeof scoreSnap>, day: string | null, saved: SavedScores) {
  const { final, ...parts } = worked;
  const kept = day === null ? undefined : saved.get(day);
  return kept === undefined || kept === final ? { final, parts, differs: false } : { final: kept, parts: NO_PARTS, differs: true };
}

/** The rules whose points differ between two bars, worked out by the same scorer as both scores. */
function movedRules(snap: Snap, prev: Snap, prevPrev: Snap | null) {
  const before = scoreRules(scoreInputs(prev, prevPrev));
  const after = scoreRules(scoreInputs(snap, prev));
  return SCORE_RULES.flatMap(({ key }) => (before[key] === after[key] ? [] : [{ rule: key, before: before[key], after: after[key] }]));
}

export function statusFor(score: number, prev: number | null): SignalStatus {
  if (score >= ALERT_THRESHOLD) return 'strong_setup';
  if (score >= WATCHLIST_THRESHOLD) return 'watchlist_setup';
  if (prev != null && prev >= ALERT_THRESHOLD && score < WATCHLIST_THRESHOLD) return 'invalidated';
  if (prev != null && score < prev - CHANGE_THRESHOLD) return 'weakening';
  return 'no_signal';
}

export function actionFor(status: SignalStatus): ActionState {
  if (status === 'strong_setup') return 'buy_review';
  if (status === 'watchlist_setup') return 'watch';
  if (status === 'weakening') return 'do_not_add';
  if (status === 'invalidated') return 'invalidated';
  return 'hold';
}

export function lifecycleFor(status: SignalStatus, prevStatus: SignalStatus | null, scoreDelta: number): LifecycleState {
  // Mirrors signal_engine.py lifecycle_state_for, including the previous_status is None branch.
  if (prevStatus === null) {
    return status === 'strong_setup' || status === 'watchlist_setup' ? 'new_signal' : 'unchanged';
  }
  if (status === 'invalidated') return 'invalidated';
  if (prevStatus !== 'strong_setup' && status === 'strong_setup') return 'upgraded';
  if (prevStatus === 'strong_setup' && status === 'watchlist_setup') return 'downgraded';
  if ((prevStatus === 'invalidated' || prevStatus === 'weakening') && (status === 'watchlist_setup' || status === 'strong_setup')) {
    return 'recovered';
  }
  if (Math.abs(scoreDelta) >= CHANGE_THRESHOLD) return scoreDelta > 0 ? 'upgraded' : 'downgraded';
  if (prevStatus === status) return 'continuing';
  return 'unchanged';
}

function explanationFor(s: Snap, action: ActionState): SignalExplanation {
  const triggeredBecause: string[] = [];
  const missingConfirmation: string[] = [];
  const riskNotes = ['Signal is technical only and does not include earnings, filings, or news context'];

  if (s.rsi14 < 50 && s.rsiD1 > 0) triggeredBecause.push('RSI is below 50 and rising');
  else missingConfirmation.push(s.rsi14 < 50 ? 'RSI is below 50 but not rising yet' : 'RSI is not yet below 50');

  if (s.hist < 0 && s.histD1 > 0) triggeredBecause.push('MACD histogram is negative but improving');
  else missingConfirmation.push('MACD histogram recovery is not confirmed');

  if (s.distFrom60Low != null && s.distFrom60Low <= 10) triggeredBecause.push('Price is within 10% of the 60-period low');
  else missingConfirmation.push('Price is not close enough to the 60-period low');

  if (s.volumeRatio != null && s.volumeRatio >= 0.8) triggeredBecause.push('Volume is at least 80% of the 20-period average');
  else missingConfirmation.push('Volume confirmation is weak');

  if (s.macd <= s.macdSignal) missingConfirmation.push('MACD bullish cross has not occurred yet');

  return { action, triggeredBecause, missingConfirmation, riskNotes };
}

function summaryFor(s: Snap): SignalRow['summary'] {
  const rsiZone = s.rsi14 < 30 ? 'oversold' : s.rsi14 > 70 ? 'overbought' : s.rsi14 < 50 ? 'below neutral' : 'above neutral';
  return {
    rsi: `RSI ${s.rsi14.toFixed(1)} ${s.rsiD1 >= 0 ? 'rising' : 'falling'} (${rsiZone}).`,
    macd: `MACD histogram ${s.hist.toFixed(2)} ${s.histD1 >= 0 ? 'improving' : 'fading'}.`,
    volume: s.volumeRatio != null ? `Volume ${s.volumeRatio.toFixed(2)}x the 20-day average.` : 'Volume context building.',
    trend:
      s.priceVsSma200 != null
        ? `Price is ${s.priceVsSma200 >= 0 ? 'above' : 'below'} the 200-day SMA (${s.priceVsSma200.toFixed(1)}%).`
        : 'Trend context building.',
    price: s.distFrom60Low != null ? `Price is ${s.distFrom60Low.toFixed(1)}% above the 60-day low.` : 'Price location building.',
  };
}

// ---- Public API ------------------------------------------------------------

// Exported for the per-symbol refresh route (/api/signals/[symbol]) so an open
// drawer can pull current engine numbers instead of the page-load snapshot.
// `worked` asks for the score as the day's figures give it now, for the job that saves it.
export async function buildLiveSignal(symbol: string, receiveHistory?: DashboardPriceHistory['receive'], asks?: ListAsks, { worked = false }: { worked?: boolean } = {}): Promise<Partial<SignalRow> | null> {
  if (await isRetired(symbol)) return null;
  const [ohlcv, saved] = await Promise.all([fetchOhlcv(symbol, { asks }), worked ? new Map<string, number>() : savedScores(symbol)]);
  if (!ohlcv) return null;

  const { close } = ohlcv;
  const scored = settledBars(ohlcv);
  const { rsi, macdLine, signal, hist } = indicatorsOf(scored.close);

  // The engine judges FINISHED sessions only, exactly like the hourly worker (which drops the bar still
  // forming). While the session is open Yahoo's newest daily bar is a few minutes of trading: scored,
  // its volume reads 0.05x and every status moves. So the engine reads the last full day; only the
  // price and the day's change stay live.
  const last = close.length - 1;
  const judgedAt = judgedAtOf(ohlcv, Date.now());
  const sessionFinal = lastBarIsFinal(ohlcv, judgedAt);
  const i = sessionFinal ? last : last - 1;
  if (receiveHistory && ohlcv.currency && /^[A-Z]{3}$/.test(ohlcv.currency)) {
    const end = sessionDayOf(ohlcv, i);
    if (end) {
      // A year of finished closes: the ticker page's price card draws 1W to 1Y from it, and More about's month
      // table cuts its own month (price-range.ts).
      const cutoff = new Date(Date.parse(end) - PRICE_HISTORY_DAYS * 86_400_000).toISOString().slice(0, 10);
      const points = new Map<string, number>();
      for (let index = i; index >= 0; index--) {
        const date = sessionDayOf(ohlcv, index);
        if (date && date < cutoff) break;
        const value = close[index];
        if (date && Number.isFinite(value) && value > 0 && !points.has(date)) points.set(date, value);
      }
      receiveHistory({ currency: ohlcv.currency, points: [...points].reverse().map(([date, value]) => ({ date, value })) });
    }
  }
  // A finished session Yahoo sent without its close: what is read is the day before, and the screen says so.
  const behind = sessionBehind(ohlcv, judgedAt);
  const snap = buildSnap(scored, rsi, macdLine, signal, hist, i);
  const prevSnap = buildSnap(scored, rsi, macdLine, signal, hist, i - 1);
  // Third snapshot (i-2) so the previous candle's score and STATUS are computed like-for-like
  // with the current one: scoreSnap's volume-vs-previous term needs a prior snap, and statusFor
  // needs a prior score to ever return 'weakening'/'invalidated'. Without it, scoreDelta was
  // inflated by up to 5 and the 'recovered' lifecycle branch was unreachable (parity with
  // signal_engine.py's previous-status logic).
  const prevPrevSnap = buildSnap(scored, rsi, macdLine, signal, hist, i - 2);
  if (!snap) return null;

  const from = sessionDayOf(ohlcv, i - 1);
  const to = sessionDayOf(ohlcv, i);
  const score = shownScore(scoreSnap(snap, prevSnap), to, saved);
  const prevScore = prevSnap ? shownScore(scoreSnap(prevSnap, prevPrevSnap), from, saved) : null;
  const prevPrevScore = prevPrevSnap ? shownScore(scoreSnap(prevPrevSnap, null), sessionDayOf(ohlcv, i - 2), saved) : null;
  const differs = score.differs || prevScore?.differs === true;
  // No previous bar to score: a first scan, so the change is null (never "+0"). The lifecycle still
  // reads it as no move, as before.
  const scoreDelta = prevScore ? score.final - prevScore.final : null;
  const exchange = exchangeOf(symbol);
  // Two finished bars scored by this call only. Never mix a stored hourly scan or an older set of rules.
  const dailyComparison = prevSnap && prevScore && from && to && adjacentSessions(from, to, exchange)
    ? {
        symbol, from, to, before: prevScore.parts,
        rules: { before: SCORE_RULES_VERSION, after: SCORE_RULES_VERSION },
        ...(differs ? {} : { moved: movedRules(snap, prevSnap, prevPrevSnap) }),
        readings: {
          rsi: prevSnap.rsi14, macdHistogram: prevSnap.hist, distanceFromLow: prevSnap.distFrom60Low,
          priceVsSma200: prevSnap.priceVsSma200, volumeRatio: prevSnap.volumeRatio,
        },
        twoBefore: { rsi: snap.rsi14 - snap.rsiD2, macdHistogram: snap.hist - snap.histD2 },
      } : null;
  const status = statusFor(score.final, prevScore ? prevScore.final : null);
  const prevStatus = prevScore ? statusFor(prevScore.final, prevPrevScore ? prevPrevScore.final : null) : null;
  const action = actionFor(status);

  // The day's move is this bar against the session before it. With no bar for that session it is not known: NaN,
  // never a flat 0 and never two days' move under one day's name (sessionSkipped).
  const prevClose = close[last - 1];
  const dayMove = prevClose && !sessionSkipped(ohlcv, symbol, last - 1, last) ? ((close[last] - prevClose) / prevClose) * 100 : Number.NaN;
  const macdImproving = snap.histD1 >= 0;
  // The worker's own rules on these daily bars (src/lib/engine-read.ts): the trend state, and the MACD state
  // behind the plain read, so a live row and a stored row with the same facts say the same thing.
  const finite = (n: number | undefined) => (n != null && Number.isFinite(n) ? n : null);
  const engineMacd = macdStateOf(snap.macd, snap.macdSignal, finite(macdLine[i - 1]), finite(signal[i - 1]), snap.hist, snap.histD1);

  return {
    score: Math.round(score.final),
    scoreDelta: scoreDelta === null ? null : Math.round(scoreDelta),
    status,
    previousStatus: prevStatus,
    actionState: action,
    lifecycleState: lifecycleFor(status, prevStatus, scoreDelta ?? 0),
    scoreBreakdown: score.parts,
    savedScoreDiffers: differs,
    close: close[last],
    // NaN, not 0: this daily feed cannot measure an hourly change, and a placeholder 0
    // rendered as a measured flat hour ("+0.0%"). NaN renders '-' via the signed
    // formatters; the supabase merge restores the DB's real hourly value (2026-08-14).
    priceChange1h: Number.NaN,
    priceChange1d: dayMove,
    rsi: snap.rsi14,
    previousRsi: rsi[i - 1],
    rsiDelta: snap.rsiD1,
    macdHistogram: snap.hist,
    previousMacdHistogram: hist[i - 1],
    histDelta: snap.histD1,
    macdState: snap.hist >= 0 ? (macdImproving ? 'Above signal, rising' : 'Above signal, fading') : (macdImproving ? 'Below signal, improving' : 'Below signal, weakening'),
    histogramSlope: snap.histD1,
    // NaN for unmeasured, never 0: "0.0% above the 60-day low" and "0.00x volume" are
    // specific readings the feed did not take (2026-08-14 audit). Formatters render '-'.
    volumeRatio: snap.volumeRatio ?? Number.NaN,
    distanceFromLow: snap.distFrom60Low ?? Number.NaN,
    priceVsSma20: snap.priceVsSma20 ?? Number.NaN,
    priceVsSma50: snap.priceVsSma50 ?? Number.NaN,
    priceVsSma200: snap.priceVsSma200 ?? Number.NaN,
    trendState: trendStateOf(snap.close, snap.sma20, snap.sma50, snap.sma200),
    // When the prices behind these values were read - without it the demo base's authored
    // '2026-06-02' stamp survived the merge and fresh reads claimed to be months stale
    // (2026-08-14 audit). Not "now": the price answer is cached for ten minutes.
    lastUpdated: ohlcv.readAt,
    scoredOn: 'daily',
    // Whether the newest bar is a finished session: until the close (plus settling) the price is still moving.
    priceFinal: sessionFinal,
    // While the session is open: the exchange's own day of the bar the engine read, so the screen can say so.
    ...(sessionFinal ? {} : { scoredThrough: sessionDayOf(ohlcv, i) }),
    ...(behind ? { priceBehind: true, scoredThrough: sessionDayOf(ohlcv, i) } : {}),
    // The exchange's own day of the bar every engine field was read from, for every path to name (row 639).
    scoredDay: to,
    dailyComparison,
    priceDay: sessionDayOf(ohlcv, last),
    explanation: {
      ...explanationFor(snap, action),
      plainRead: plainReadOf({ status, macdState: engineMacd, distanceFromLow: snap.distFrom60Low, daily: true }),
    },
    summary: summaryFor(snap),
  };
}

// ---- The last completed session ------------------------------------------------

/** A regular US session, open to close, in seconds. Used only to place a bar on its own day. */
const SESSION_SECONDS = 6.5 * 3600;
/** How long after the close a session's bar is trusted as final. */
const SETTLE_SECONDS = 600;
/** The ASX's closing auction prints about ten minutes after trading stops at 4pm, so its day is given longer, as in market/daily-closes.ts. */
const ASX_SETTLE_SECONDS = 1800;

export interface LiveSessionBar {
  /** An instant late on this session's own New York day, as ISO - the same for its close and its score. */
  time: string;
  close: number;
  /** The engine's score at this bar, unrounded, and the status it gives - like-for-like with the screen. */
  score: number;
  status: SignalStatus;
  volumeRatio: number | null;
}

export interface LiveSession {
  symbol: string;
  /** The newest session that has CLOSED, and the one before it. */
  session: LiveSessionBar;
  prior: LiveSessionBar;
  /** When the prices behind it were read from the source: an old cached answer keeps its old time. */
  readAt?: string;
}

/**
 * The instant a kept price answer is judged at: when it was read, or `nowMs` when that is earlier. An answer read while
 * the market was open holds a price from mid-session. Told by the clock alone, that price would pass for the close as
 * soon as the market shut, for as long as the answer was kept.
 */
function judgedAtOf(ohlcv: Pick<Ohlcv, 'readAt'>, nowMs: number): number {
  return Math.min(nowMs, Date.parse(ohlcv.readAt));
}

/**
 * Whether the newest bar is a finished session. Yahoo's daily series ends with today's bar while
 * the market is open, and that bar keeps moving. A read of "the session" must never be written
 * from it, so until its close has passed (plus a few minutes for the print to settle) the session
 * is the bar before.
 *
 * Days are the exchange's own. The ASX opens at 10am Sydney, still the day before in New York, and shuts after
 * New York's midnight: by New York days a finished ASX bar never matched its own session, and read as open
 * until about 10:50pm Sydney.
 */
export function lastBarIsFinal(ohlcv: Pick<Ohlcv, 'time' | 'period'> & { zone?: string | null }, nowMs: number): boolean {
  const last = ohlcv.time[ohlcv.time.length - 1];
  if (!Number.isFinite(last)) return false;
  const now = nowMs / 1000;
  const { period } = ohlcv;
  const zone = ohlcv.zone ?? null;
  // The bar for the session Yahoo calls current - whatever instant of that day it is stamped with -
  // is final once that session has closed (its own close, so an early one counts).
  if (period && sessionDayOf({ time: [last], zone }, 0) === sessionDayOf({ time: [period.start], zone }, 0)) {
    return now >= period.end + (zone === 'Australia/Sydney' ? ASX_SETTLE_SECONDS : SETTLE_SECONDS);
  }
  // An older bar. A full session after its stamp is a safe upper bound for when its day ended.
  return now >= last + SESSION_SECONDS + SETTLE_SECONDS;
}

/**
 * Whether the series stops a session short: Yahoo sent the newest bar with no close and no print to
 * stand in for it, and that bar's session has finished. Then the day read is the one before (row 629).
 */
export function sessionBehind(ohlcv: Pick<Ohlcv, 'period' | 'unreadStamp' | 'zone'>, nowMs: number): boolean {
  const stamp = ohlcv.unreadStamp;
  if (stamp == null || !Number.isFinite(stamp)) return false;
  return lastBarIsFinal({ time: [stamp], period: ohlcv.period, zone: ohlcv.zone }, nowMs);
}

function validZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

/**
 * The EXCHANGE's calendar day (YYYY-MM-DD) of bar `index` - Sydney's own day for an .AX name, New York's
 * for a US one. Yahoo stamps a bar at its session open, so that instant falls on the session's own day
 * in the exchange's zone. Falls back to New York when Yahoo did not name a zone. Null when the bar has
 * no timestamp.
 */
export function sessionDayOf(ohlcv: Pick<Ohlcv, 'time' | 'zone'>, index: number): string | null {
  const stamp = ohlcv.time[index];
  if (!Number.isFinite(stamp)) return null;
  const zone = ohlcv.zone ?? 'America/New_York';
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(stamp * 1000));
}

/** Whether two bars, one straight after the other, are one day on the exchange. Bars a day or more apart never are, so the calendar is asked only of the rest. */
function sameDay(earlier: number | undefined, later: number, zone: string): boolean {
  if (earlier === undefined || !(Math.abs(later - earlier) < 86_400)) return false;
  return sessionDayOf({ time: [earlier], zone }, 0) === sessionDayOf({ time: [later], zone }, 0);
}

/**
 * Whether the exchange held a session between these two bars that the series has no bar for. A day's move is one
 * bar against the bar before it, so with a session missing between them it is two days' move under one day's name.
 * The figures pinned 37 minutes after the close of Wed 23 Dec 2026 had Monday's bar straight before Wednesday's
 * for all 62 names: COHR read -8.0% for a day it rose 5.3%, and the read written from them stayed on the Updates
 * page for half a day. Most likely the source's usual blank close on a finished day's bar (settledClose) was
 * still there for Tuesday a day later, and a row with no close is dropped. Not proven: the answer was not kept.
 */
export function sessionSkipped(ohlcv: Pick<Ohlcv, 'time' | 'zone'>, symbol: string, earlier: number, later: number): boolean {
  const from = sessionDayOf(ohlcv, earlier);
  const to = sessionDayOf(ohlcv, later);
  if (!from || !to) return false;
  return (tradingDaysSkipped(from, to, exchangeOf(symbol)) ?? 0) > 0;
}

const NEW_YORK_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The New York calendar day (YYYY-MM-DD) an instant falls on - the day a US session belongs to. */
export function newYorkDay(epochSeconds: number): string {
  return NEW_YORK_DAY.format(new Date(epochSeconds * 1000));
}

/**
 * One name's last COMPLETED session and the one before it, scored by the same engine and from the
 * same price history as the screen (buildLiveSignal) - so what an update says about a session can
 * never disagree with what the app shows for it. Null when prices are unavailable, the history is
 * too short to score, Yahoo sent no timestamps to date the bars with, or the series has no bar for the
 * session before this one (sessionSkipped).
 */
export async function buildLiveSession(symbol: string, nowMs: number = Date.now()): Promise<LiveSession | null> {
  const [ohlcv, saved] = await Promise.all([fetchOhlcv(symbol, { askAgain: true }), savedScores(symbol)]);
  if (!ohlcv) return null;

  const { close, time } = ohlcv;
  const scored = settledBars(ohlcv);
  const { rsi, macdLine, signal, hist } = indicatorsOf(scored.close);

  const k = lastBarIsFinal(ohlcv, judgedAtOf(ohlcv, nowMs)) ? close.length - 1 : close.length - 2;
  if (k < 4 || !Number.isFinite(time[k]) || !Number.isFinite(time[k - 1])) return null;
  // The session's move is its bar against the one before: no figures when that is not the session before.
  if (sessionSkipped(ohlcv, symbol, k - 1, k)) return null;

  // The score at a bar needs the bar before it (the volume term); its status needs the score
  // before that (weakening / invalidated are relative). Same construction as buildLiveSignal.
  const snapAt = (i: number) => buildSnap(scored, rsi, macdLine, signal, hist, i);
  const scoreAt = (i: number): number | null => {
    const snap = snapAt(i);
    return snap ? shownScore(scoreSnap(snap, snapAt(i - 1)), sessionDayOf(ohlcv, i), saved).final : null;
  };
  const now = snapAt(k);
  const before = snapAt(k - 1);
  const score = scoreAt(k);
  const priorScore = scoreAt(k - 1);
  if (!now || !before || score == null || priorScore == null) return null;

  const stamp = (i: number) => new Date((time[i] + SESSION_SECONDS) * 1000).toISOString();
  return {
    symbol,
    readAt: ohlcv.readAt,
    session: { time: stamp(k), close: close[k]!, score, status: statusFor(score, priorScore), volumeRatio: now.volumeRatio },
    prior: { time: stamp(k - 1), close: close[k - 1]!, score: priorScore, status: statusFor(priorScore, scoreAt(k - 2)), volumeRatio: before.volumeRatio },
  };
}

/** The score at one finished session, on the exchange's own day (YYYY-MM-DD). */
export interface ScoreDay {
  day: string;
  score: number;
}

interface FinishedScore {
  day: string;
  final: number;
  close: number;
}

/**
 * The engine's own score, unrounded, at each finished session of the last `days` calendar days, oldest first. A day that
 * was saved has its saved score, from as far back as `savedDays`.
 */
async function finishedScores(symbol: string, days: number, nowMs: number, savedDays = days): Promise<FinishedScore[]> {
  if (await isRetired(symbol)) return [];
  const [ohlcv, saved] = await Promise.all([fetchOhlcv(symbol), savedScores(symbol, savedDays)]);
  return ohlcv ? scoresIn(ohlcv, days, nowMs, saved) : [];
}

function scoresIn(ohlcv: Ohlcv, days: number, nowMs: number, saved: SavedScores): FinishedScore[] {
  const { close } = ohlcv;
  const scored = settledBars(ohlcv);
  const { rsi, macdLine, signal, hist } = indicatorsOf(scored.close);
  const snapAt = (i: number) => buildSnap(scored, rsi, macdLine, signal, hist, i);
  const end = lastBarIsFinal(ohlcv, judgedAtOf(ohlcv, nowMs)) ? close.length - 1 : close.length - 2;
  const newest = sessionDayOf(ohlcv, end);
  if (!newest) return [];
  const cutoff = new Date(Date.parse(newest) - days * 86_400_000).toISOString().slice(0, 10);

  const out: FinishedScore[] = [];
  for (let i = end; i > 0; i--) {
    const day = sessionDayOf(ohlcv, i);
    const snap = snapAt(i);
    if (!day || day < cutoff || !snap) break;
    out.push({ day, final: shownScore(scoreSnap(snap, snapAt(i - 1)), day, saved).final, close: close[i]! });
  }
  return out.reverse();
}

/**
 * One name's score at each finished session of the last `days` calendar days, oldest first: the small
 * chart under an Ask answer. Nothing is stored for it. The engine reads the same year of daily closes it
 * scores the name from now and works out each day's score from the bars up to that day, so the last figure is
 * the score on screen. A day before the bars the score needs ends the line. Empty when there is nothing to read.
 */
export async function buildScoreHistory(symbol: string, days = 30, nowMs: number = Date.now()): Promise<ScoreDay[]> {
  return (await finishedScores(symbol, days, nowMs)).map(({ day, final }) => ({ day, score: Math.round(final) }));
}

/** A name's past scores with the close each was worked out at, for the line on its own page. */
export interface ScoreRead {
  days: Array<ScoreDay & { close: number }>;
  /** The day of the first close the source sent. A year back for most names, and later for one that listed since. */
  since: string | null;
  currency: string | null;
}

/** How far the first close may sit after the first day of trading: a new listing's first days can come without a close. */
const FIRST_DAYS_MS = 7 * 86_400_000;

/** Too few closes for a score, from a company that was trading well before the first of them: Yahoo left the rest out. */
function cutShort({ close, time, firstTrade }: Ohlcv): boolean {
  const from = time[0];
  return close.length < CLOSES_TO_SCORE && typeof firstTrade === 'number' && from !== undefined && (from - firstTrade) * 1000 > FIRST_DAYS_MS;
}

/**
 * The scores of `buildScoreHistory` with their closes. Null when the prices could not be read or came back cut short,
 * which is not the same as a company too new to have enough of them.
 */
export async function buildScoreLine(symbol: string, days: number, nowMs: number = Date.now()): Promise<ScoreRead | null> {
  if (await isRetired(symbol)) return null;
  let ohlcv = await fetchOhlcv(symbol, { least: 1 });
  // A short answer is kept for ten minutes like any other, so it is asked for once more past the cache: without that, Try again reads the same one.
  if (ohlcv && cutShort(ohlcv)) ohlcv = await readOhlcv(symbol, { cache: 'no-store' }, YAHOO_TIMEOUT_MS, 1);
  if (!ohlcv || cutShort(ohlcv)) return null;
  // A name too new for a score today has none on its past days either.
  const scores = ohlcv.close.length < CLOSES_TO_SCORE ? [] : scoresIn(ohlcv, days, nowMs, await savedScores(symbol, days));
  return {
    days: scores.map(({ day, final, close }) => ({ day, score: Math.round(final), close })),
    since: sessionDayOf(ohlcv, 0),
    currency: ohlcv.currency ?? null,
  };
}

/** Whether a name was a strong setup at one finished session, on the exchange's own day (YYYY-MM-DD). */
export interface StrongDay {
  day: string;
  strong: boolean;
}

/**
 * The same sessions as `buildScoreHistory`, each strong or not by the engine's own rule. That rule reads the score
 * before it is rounded, so a 74.6 shown as 75 is not strong here either, as on the name's row.
 */
export async function buildStrongDays(symbol: string, days = 30, nowMs: number = Date.now()): Promise<StrongDay[]> {
  // Asked for every name at once, so only the scores already read for the list are used.
  return (await finishedScores(symbol, days, nowMs, SHARED_DAYS)).map(({ day, final }) => ({ day, strong: statusFor(final, null) === 'strong_setup' }));
}

/** One day the exchange traded: its finished close, or null when the source sent none for it. */
export interface DatedClose {
  /** The exchange's own day, YYYY-MM-DD. */
  day: string;
  close: number | null;
}

/**
 * A name's finished closes over the last `days` calendar days, oldest first, for a small line beside its price.
 * They come from the read that already scored the name (one cached answer per name, 10 minutes), so a screen
 * that shows the score asks for nothing new.
 *
 * Every day the exchange traded in the span is there. A day the source sent no close for is null, never left
 * out, so a line breaks at it and is never joined across it; so is each day before a new listing's first bar,
 * and a finished day whose close has not been sent yet. A day still trading is not a close and is left out.
 *
 * Null when the prices cannot be read, carry no dates, or hold under two closes in the span.
 *
 * The newest bar is a close only if it already was when the answer was read (judgedAtOf), so the line ends on the day the
 * score beside it was read from. `askAgain` asks past the cache for an answer that has outlived it.
 */
export async function recentCloses(symbol: string, days = 30, nowMs: number = Date.now(), { askAgain = false }: { askAgain?: boolean } = {}): Promise<DatedClose[] | null> {
  if (await isRetired(symbol)) return null;
  const ohlcv = await fetchOhlcv(symbol, { askAgain });
  if (!ohlcv) return null;

  const judgedAt = judgedAtOf(ohlcv, nowMs);
  const newest = lastBarIsFinal(ohlcv, judgedAt) ? ohlcv.close.length - 1 : ohlcv.close.length - 2;
  const read = sessionDayOf(ohlcv, newest);
  if (!read) return null;
  // A finished day sent without its close ends the span, as a day with no close.
  const unread = sessionBehind(ohlcv, judgedAt) ? sessionDayOf({ time: [ohlcv.unreadStamp ?? Number.NaN], zone: ohlcv.zone }, 0) : null;
  const end = unread && unread > read ? unread : read;
  const start = new Date(Date.parse(end) - days * 86_400_000).toISOString().slice(0, 10);

  const closeOf = new Map<string, number | null>();
  for (let index = newest; index >= 0; index--) {
    const day = sessionDayOf(ohlcv, index);
    if (day && day < start) break;
    const close = ohlcv.close[index];
    if (day && !closeOf.has(day) && Number.isFinite(close) && close > 0) closeOf.set(day, close);
  }
  if (closeOf.size < 2) return null;

  // The days it traded with no bar. Past the end of the holiday list a holiday cannot be told from a missing
  // day (tradingDaysSkipped is null there), so none is claimed.
  const exchange = exchangeOf(symbol);
  if (tradingDaysSkipped(start, end, exchange) !== null) {
    for (const cursor = new Date(`${start}T00:00:00Z`); cursor.toISOString().slice(0, 10) <= end; cursor.setUTCDate(cursor.getUTCDate() + 1)) {
      const day = cursor.toISOString().slice(0, 10);
      if (!closeOf.has(day) && isTradingDayOn(day, exchange)) closeOf.set(day, null);
    }
  }
  return [...closeOf].sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, close]) => ({ day, close }));
}

/**
 * Overlay real computed signal fields onto the given signals (demo or Supabase),
 * matched by symbol. Returns the array unchanged for any symbol that can't be
 * computed (network/parse failure), so the dashboard never regresses below demo.
 */
/** Max simultaneous upstream OHLCV fetches, so a cold cache can't fan out N calls at once. */
const LIVE_FETCH_CONCURRENCY = 8;

export async function applyLiveSignals(
  signals: SignalRow[],
  /**
   * Provenance of the BASE rows. 'db' rows carry the hourly worker's real
   * price_change_1h, which must survive the merge (the live recompute cannot measure
   * it); 'demo' rows carry an AUTHORED 1h that must NOT survive - it renders '-'
   * instead (2026-08-14 audit).
   */
  base: 'db' | 'demo' = 'db',
  history?: DashboardPriceHistory,
): Promise<SignalRow[]> {
  if (signals.length === 0) return signals;

  // Bounded worker pool: at most LIVE_FETCH_CONCURRENCY Yahoo requests in flight regardless of how
  // many signals render. Each fetch is still cached 10 min (see fetchOhlcv), so a warm page pays
  // nothing; this only caps the cold-cache burst that used to block the render with ~80 parallel calls.
  const out = new Array<SignalRow>(signals.length);
  let cursor = 0;
  const asks: ListAsks = { missed: 0, by: Date.now() + LIST_MS };
  // The name a page is about is read first, so it is never one of those the list ran out of time for.
  const own = signals.findIndex(({ symbol }) => symbol.toUpperCase() === history?.symbol);
  const order = [...signals.keys()].sort((a, b) => Number(b === own) - Number(a === own));
  async function worker(): Promise<void> {
    while (cursor < signals.length) {
      const index = order[cursor++]!;
      const signal = signals[index]!;
      const computed = await buildLiveSignal(signal.symbol, history?.symbol === signal.symbol.toUpperCase() ? history?.receive : undefined, asks);
      out[index] = computed
        ? {
            ...signal,
            ...computed,
            priceChange1h:
              base === 'db' && Number.isFinite(signal.priceChange1h)
                ? signal.priceChange1h
                : (computed.priceChange1h ?? Number.NaN),
          }
        : // The recompute failed. A database row is still the worker's real last scan; an authored
          // row is a sample, and is marked so nothing downstream speaks of it as a live figure.
          base === 'demo'
          ? { ...signal, sample: true }
          : signal;
    }
  }
  await Promise.all(Array.from({ length: Math.min(LIVE_FETCH_CONCURRENCY, signals.length) }, worker));
  return out;
}
