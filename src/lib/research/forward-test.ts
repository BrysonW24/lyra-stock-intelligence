/**
 * Does a highly ranked company go on to beat the average one? The forward test of rank.ts.
 *
 * THE RULE, written down on 31 December 2026, before a single day had been saved or any result read. It is never tuned
 * to a result: a change starts the count again and is dated here.
 *
 * - PERIODS. Recovery is 20 trading days, six-month 126 and three-year 756, on the company's own exchange. Each runs
 *   from the close of the first session to open after the assessment was written.
 * - KNOWN ON THE DAY. A row written once the next New York session had opened is left out and counted. A company is
 *   tested on the newest row saved before that open: a correction made in time is read, and one made later never is. The
 *   top fifth is picked before any later price is looked at.
 *   (CHANGED on 1 January 2027. Until then only the first row was read, so an error found the same night stayed for good.
 *   One day was saved, no correction was, and no period had finished, so no result had been seen and no count is lost.)
 * - WHO IS TESTED. Companies with COVERAGE_NEEDED or more, and with financials read for the two longer horizons, which
 *   could reach that line on price alone. The rest are tested on their own, never mixed in.
 * - THE TOP FIFTH is the highest fifth by score. Every company level with the last of them is in it too: rank.ts orders
 *   equal scores by letter, and a letter is not evidence.
 * - AGAINST WHAT. The top fifth, less one round trip of costs, against every tested company in equal shares, and against
 *   the index fund for each company's own exchange over the same sessions. The same companies in order of price alone
 *   are shown beside it, because recovery leans on price and could pass without any other source helping. Dividends are
 *   left out on every side, so this compares prices and not all that a holder was paid.
 * - A COMPANY THAT WAS BOUGHT OR FAILED counts at its final value, or its last close when that is not known, and is
 *   named. Leaving it out would hide the worst results. One that only changed its ticker is followed under the new one.
 *   When more than MOST_WITHOUT_A_CLOSE of a day's companies have no closing price and no known ending, the prices are
 *   at fault and the day is not counted.
 * - LUCK. Days close together share most of their period, so only periods that do not overlap are evidence. They are read
 *   at 6, 12, 24 and 48 of them, and between those the last reading stands: looking every day until it passes would find
 *   luck. The average gap must clear Student's t at 99%, strict because there are four readings and three horizons. It
 *   must also be above zero both when the index fund rose and when it fell, with MIN_SPELLS_EACH_WAY of each.
 * - A NEW VERSION of the weights or of a factor's rule starts the count again.
 *
 * Pure: it reads saved rows and the prices it is given.
 */
import { endedListing } from '@/lib/ended-listings';
import { exchangeOf, isTradingDayOn, type Exchange } from '@/lib/market-calendar';
import { MIN_SPELLS_EACH_WAY, ROUND_TRIP_COST_PCT } from '@/lib/score-test';
import { tradingDayAfter } from '@/lib/trading/pretend-trades';
import type { Assessment, RankHorizon } from './assessment-rows';

export const PERIOD_SESSIONS: Record<RankHorizon, number> = { recovery: 20, 'six-month': 126, 'three-year': 756 };
export const COVERAGE_NEEDED = 60;
const NEEDS_FINANCIALS: Record<RankHorizon, boolean> = { recovery: false, 'six-month': true, 'three-year': true };
/** Below this many companies the top fifth is too few to average. */
export const MIN_COMPANIES = 25;
export const MOST_WITHOUT_A_CLOSE = 0.05;
export const INDEX_FUND: Record<Exchange, string> = { US: 'QQQ', ASX: 'STW.AX' };
/** How many separate periods a reading takes, and how many standard errors the gap must clear at that reading. */
export const READINGS = [
  { periods: 6, line: 4.03 },
  { periods: 12, line: 3.11 },
  { periods: 24, line: 2.81 },
  { periods: 48, line: 2.68 },
] as const;
/** Added to the line, so a gap of that size would show four times in five. */
const POWER_80 = 0.84;

export type ForwardVerdict = 'too early' | 'behind' | 'ahead, could be luck' | 'ahead';

export interface Prices {
  /** A close adjusted for splits, or null when there is none for that day. */
  closeOn: (symbol: string, day: string) => number | null;
  /** What one share was finally worth, adjusted for splits, and the day the company was bought or failed. Null when not known. */
  finalValue: (symbol: string) => { worth: number; on: string } | null;
  /** The last day every exchange's closes have been read for. A period running past it is not finished. */
  readTo: string;
}

/** One assessment day whose period is over. Every figure is a percentage. */
export interface CountedDay {
  day: string;
  /** The last day any company's period ran to. */
  endsOn: string;
  companies: number;
  topFifth: number;
  /** Counted at a final value or a last close, because there was no close at the end. */
  endedEarly: string[];
  /** No close at the start, so nobody could have bought it. Left out of the averages. */
  noStart: string[];
  topPct: number;
  averagePct: number;
  /** The index funds, weighted as the top fifth is across exchanges. */
  fundPct: number;
  /** After costs. */
  overAverage: number;
  overFund: number;
  /** Against the top fifth by price alone, which pays the same costs. Null when no price score was saved. */
  overPriceOnly: number | null;
}

export interface Gap {
  meanPct: number;
  /** How far the mean could be out by chance alone, at this reading's line. */
  marginPct: number;
  /** The smallest true gap this much history would show, four times in five. */
  showablePct: number;
  clear: boolean;
}

export interface GroupResult {
  verdict: ForwardVerdict;
  /** Every counted day, oldest first. Most overlap, so this is never the size of the evidence. */
  days: CountedDay[];
  /** The days whose periods do not overlap: what the verdict rests on. */
  separate: CountedDay[];
  /** How many of those the verdict was read at. Null until the first reading. */
  readAt: number | null;
  overAverage: Gap | null;
  overFund: Gap | null;
  /** Shown, and no part of the verdict. */
  overPriceOnly: Gap | null;
  /** The worst separate period against the average company. */
  worstPct: number | null;
  /** The gap against the average company, split by whether the index fund rose or fell. No periods, no mean. */
  fundRose: { periods: number; meanPct: number | null };
  fundFell: { periods: number; meanPct: number | null };
  /** Days not counted, and why. `waiting` days are not finished yet. */
  notCounted: { waiting: number; tooFewCompanies: number; missingPrices: number; noFundPrice: number };
}

export interface ForwardTest {
  horizon: RankHorizon;
  version: string;
  /** The first day tested under this version. */
  from: string | null;
  tested: GroupResult;
  /** The companies with too little evidence, on their own. */
  thinEvidence: GroupResult;
  /** Rows left out, and why. */
  leftOut: { writtenLate: number; corrections: number; otherVersion: number; unreadable: number };
}

const OPENS: Record<Exchange, { zone: string; minutes: number }> = {
  US: { zone: 'America/New_York', minutes: 9 * 60 + 30 },
  ASX: { zone: 'Australia/Sydney', minutes: 10 * 60 },
};
const clockFor = (zone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
const CLOCKS: Record<Exchange, Intl.DateTimeFormat> = { US: clockFor(OPENS.US.zone), ASX: clockFor(OPENS.ASX.zone) };

/** The day and the minute of it at the exchange. */
function clockAt(at: number, exchange: Exchange): { day: string; minutes: number } {
  const part = Object.fromEntries(CLOCKS[exchange].formatToParts(at).map(({ type, value }) => [type, value]));
  return { day: `${part.year}-${part.month}-${part.day}`, minutes: Number(part.hour) * 60 + Number(part.minute) };
}

/** The first session on the exchange to open after a moment. Null past its calendar. */
function nextToOpen(at: number, exchange: Exchange): string | null {
  const { day, minutes } = clockAt(at, exchange);
  return isTradingDayOn(day, exchange) && minutes < OPENS[exchange].minutes ? day : tradingDayAfter(day, 1, exchange);
}

/** Written on or after the assessment day, and before the next New York session opened. */
export function knownOnTheDay(row: Pick<Assessment, 'assessedOn' | 'recordedAt'>): boolean {
  const at = Date.parse(row.recordedAt);
  if (!Number.isFinite(at)) return false;
  const next = tradingDayAfter(row.assessedOn, 1, 'US');
  if (next === null || clockAt(at, 'US').day < row.assessedOn) return false;
  const opening = nextToOpen(at, 'US');
  return opening !== null && opening <= next;
}

const readable = (row: Assessment): boolean =>
  row.symbol !== '' &&
  row.version !== '' &&
  Number.isFinite(row.score) &&
  row.coverage > 0 &&
  row.coverage <= 100 &&
  Number.isFinite(Date.parse(row.recordedAt)) &&
  isTradingDayOn(row.assessedOn, 'US');

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const meanOrNull = (values: readonly number[]): number | null => (values.length > 0 ? mean(values) : null);

/** The first row saved for each company each day. */
function firstRows(rows: readonly Assessment[]): Assessment[] {
  const first = new Map<string, Assessment>();
  for (const row of rows) {
    const key = `${row.assessedOn} ${row.symbol}`;
    const held = first.get(key);
    if (!held || Date.parse(row.recordedAt) < Date.parse(held.recordedAt)) first.set(key, row);
  }
  return [...first.values()];
}

/** The highest fifth by score, with everyone level with the last of them. */
function topFifthBy<T>(rows: readonly T[], scoreOf: (row: T) => number): Set<T> {
  const scores = rows.map(scoreOf).sort((a, b) => b - a);
  const last = scores[Math.ceil(rows.length / 5) - 1];
  return new Set(rows.filter((row) => scoreOf(row) >= last));
}

interface Period {
  start: string;
  end: string;
  sessions: string[];
}

function periodFrom(start: string | null, length: number, exchange: Exchange): Period | null {
  if (start === null) return null;
  const sessions = [start];
  while (sessions.length <= length) {
    const next = tradingDayAfter(sessions[sessions.length - 1], 1, exchange);
    if (next === null) return null;
    sessions.push(next);
  }
  return { start, end: sessions[length], sessions };
}

const pctMove = (from: number, to: number): number => (to / from - 1) * 100;

/** The ticker a company trades under on a day, following any change of ticker. Null once its listing has ended. */
export function tickerOn(symbol: string, day: string): string | null {
  let ticker = symbol;
  let since = '';
  for (;;) {
    const ending = endedListing(ticker);
    // An ending no later than the change that led here was another company's, on the same letters.
    if (!ending || day < ending.ended || ending.ended <= since) return ticker;
    if (ending.now === null) return null;
    since = ending.ended;
    ticker = ending.now;
  }
}

interface Move {
  /** Null when it had no price at the start. */
  pct: number | null;
  endedEarly: boolean;
  /** A close is missing and no known ending explains it. */
  unexplained: boolean;
}

/** How one company moved over its period. */
function companyMove(symbol: string, period: Period, prices: Prices): Move {
  // From the day a listing ends its ticker can belong to another company, so no later close is this one's.
  const closeOn = (day: string) => {
    const ticker = tickerOn(symbol, day);
    return ticker === null ? null : prices.closeOn(ticker, day);
  };
  const from = closeOn(period.start);
  if (from === null || from <= 0) return { pct: null, endedEarly: false, unexplained: tickerOn(symbol, period.start) !== null };
  // A value from after the period was not yet known, and one from before it is another company's.
  const names = new Set(period.sessions.map((day) => tickerOn(symbol, day)).filter((ticker) => ticker !== null));
  const final = [...names].map(prices.finalValue).find((value) => value && value.on >= period.start && value.on <= period.end);
  if (final) return { pct: pctMove(from, final.worth), endedEarly: true, unexplained: false };
  const to = closeOn(period.end);
  if (to !== null) return { pct: pctMove(from, to), endedEarly: false, unexplained: false };
  const lastClose = [...period.sessions].reverse().map(closeOn).find((close) => close !== null);
  return { pct: pctMove(from, lastClose ?? from), endedEarly: true, unexplained: tickerOn(symbol, period.end) !== null };
}

type DayResult = CountedDay | keyof GroupResult['notCounted'];

function readDay(day: string, rows: readonly Assessment[], length: number, prices: Prices): DayResult {
  if (rows.length < MIN_COMPANIES) return 'tooFewCompanies';
  const written = Math.max(...rows.map((row) => Date.parse(row.recordedAt)));
  const periods = new Map<Exchange, { period: Period; fund: number }>();
  for (const exchange of new Set(rows.map((row) => exchangeOf(row.symbol)))) {
    const period = periodFrom(nextToOpen(written, exchange), length, exchange);
    if (!period || period.end > prices.readTo) return 'waiting';
    const from = prices.closeOn(INDEX_FUND[exchange], period.start);
    const to = prices.closeOn(INDEX_FUND[exchange], period.end);
    if (from === null || to === null || from <= 0) return 'noFundPrice';
    periods.set(exchange, { period, fund: pctMove(from, to) });
  }

  // Both top fifths are fixed here, from what was saved, before any company's later price is read.
  const top = topFifthBy(rows, (row) => row.score);
  const priceRows = rows.filter((row) => row.priceScore !== null);
  const topByPrice = priceRows.length > 0 ? topFifthBy(priceRows, (row) => row.priceScore ?? 0) : new Set<Assessment>();

  const results = rows.map((row) => {
    const { period, fund } = periods.get(exchangeOf(row.symbol))!;
    return { row, fund, move: companyMove(row.symbol, period, prices) };
  });
  const priced = results.flatMap(({ row, fund, move }) => (move.pct === null ? [] : [{ row, fund, pct: move.pct, endedEarly: move.endedEarly }]));
  const noStart = results.filter(({ move }) => move.pct === null).map(({ row }) => row.symbol);
  const endedEarly = priced.filter((result) => result.endedEarly).map(({ row }) => row.symbol);
  const topResults = priced.filter(({ row }) => top.has(row));
  const unexplained = results.filter(({ move }) => move.unexplained).length;
  if (unexplained > MOST_WITHOUT_A_CLOSE * rows.length || topResults.length === 0) return 'missingPrices';

  const topPct = mean(topResults.map((result) => result.pct));
  const averagePct = mean(priced.map((result) => result.pct));
  const fundPct = mean(topResults.map((result) => result.fund));
  const priceOnlyPct = meanOrNull(priced.filter(({ row }) => topByPrice.has(row)).map((result) => result.pct));
  return {
    day,
    endsOn: [...periods.values()].reduce((last, { period }) => (period.end > last ? period.end : last), ''),
    companies: rows.length,
    topFifth: top.size,
    endedEarly,
    noStart,
    topPct,
    averagePct,
    fundPct,
    overAverage: topPct - ROUND_TRIP_COST_PCT - averagePct,
    overFund: topPct - ROUND_TRIP_COST_PCT - fundPct,
    overPriceOnly: priceOnlyPct === null ? null : topPct - priceOnlyPct,
  };
}

export function gapOf(values: readonly number[], line: number): Gap {
  const average = mean(values);
  const spread = Math.sqrt(values.reduce((sum, value) => sum + (value - average) ** 2, 0) / (values.length - 1));
  const error = spread / Math.sqrt(values.length);
  return { meanPct: average, marginPct: line * error, showablePct: (line + POWER_80) * error, clear: average > line * error };
}

function verdictOf(overAverage: Gap | null, overFund: Gap | null, rose: readonly number[], fell: readonly number[]): ForwardVerdict {
  if (!overAverage || !overFund) return 'too early';
  if (overAverage.meanPct <= 0 || overFund.meanPct <= 0) return 'behind';
  const bothWays = [rose, fell].every((gaps) => gaps.length >= MIN_SPELLS_EACH_WAY && mean(gaps) > 0);
  return overAverage.clear && overFund.clear && bothWays ? 'ahead' : 'ahead, could be luck';
}

function readGroup(rows: readonly Assessment[], length: number, prices: Prices): GroupResult {
  const byDay = new Map<string, Assessment[]>();
  for (const row of rows) byDay.set(row.assessedOn, [...(byDay.get(row.assessedOn) ?? []), row]);
  const days: CountedDay[] = [];
  const notCounted = { waiting: 0, tooFewCompanies: 0, missingPrices: 0, noFundPrice: 0 };
  for (const day of [...byDay.keys()].sort()) {
    const result = readDay(day, byDay.get(day)!, length, prices);
    if (typeof result === 'string') notCounted[result] += 1;
    else days.push(result);
  }
  const separate: CountedDay[] = [];
  for (const day of days) if (separate.length === 0 || day.day >= separate[separate.length - 1].endsOn) separate.push(day);

  const reading = [...READINGS].reverse().find(({ periods }) => separate.length >= periods) ?? null;
  const read = reading ? separate.slice(0, reading.periods) : [];
  const gap = (values: readonly (number | null)[]): Gap | null => {
    const known = values.filter((value) => value !== null);
    return reading && known.length === reading.periods ? gapOf(known, reading.line) : null;
  };
  const overAverage = gap(read.map((day) => day.overAverage));
  const overFund = gap(read.map((day) => day.overFund));
  const rose = read.filter((day) => day.fundPct > 0).map((day) => day.overAverage);
  const fell = read.filter((day) => day.fundPct <= 0).map((day) => day.overAverage);
  return {
    verdict: verdictOf(overAverage, overFund, rose, fell),
    days,
    separate,
    readAt: reading?.periods ?? null,
    overAverage,
    overFund,
    overPriceOnly: gap(read.map((day) => day.overPriceOnly)),
    worstPct: read.length > 0 ? Math.min(...read.map((day) => day.overAverage)) : null,
    fundRose: { periods: rose.length, meanPct: meanOrNull(rose) },
    fundFell: { periods: fell.length, meanPct: meanOrNull(fell) },
    notCounted,
  };
}

/** `version` names the weights and factor rules in this build. Days saved under any other are left out. */
export function forwardTest(rows: readonly Assessment[], horizon: RankHorizon, version: string, prices: Prices): ForwardTest {
  const usable = rows.filter(readable);
  const first = firstRows(usable);
  const known = first.filter(knownOnTheDay);
  // A version that comes back after another one starts again too, so only the days since the last change count.
  const changed = known.reduce((day, row) => (row.version !== version && row.assessedOn > day ? row.assessedOn : day), '');
  const current = known.filter((row) => row.assessedOn > changed);
  const enough = (row: Assessment) => row.coverage >= COVERAGE_NEEDED && (row.financialsRead || !NEEDS_FINANCIALS[horizon]);
  const length = PERIOD_SESSIONS[horizon];
  return {
    horizon,
    version,
    from: current.reduce<string | null>((day, row) => (day === null || row.assessedOn < day ? row.assessedOn : day), null),
    tested: readGroup(current.filter(enough), length, prices),
    thinEvidence: readGroup(current.filter((row) => !enough(row)), length, prices),
    leftOut: {
      unreadable: rows.length - usable.length,
      corrections: usable.length - first.length,
      writtenLate: first.length - known.length,
      otherVersion: known.length - current.length,
    },
  };
}
