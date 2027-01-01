import { cacheGet, cacheSet } from '@/lib/cache';
import { parseAdjusted } from '@/lib/market/adjusted-closes';
import { chartAddress } from '@/lib/market/chart-address';
import { keepSeconds, lastDayFinished } from '@/lib/market/daily-closes';
import { LISTED_FUNDS, type ListedFund } from '@/lib/market/etf-list';
import { parseChart } from '@/lib/world/fetch';

/**
 * What each fund on the ETF list has returned, from five years of daily closes with every payout put back in. Returns are
 * in the fund's own currency. Nothing here is a forecast, and the page says so.
 */
export interface FundFigures extends ListedFund {
  /** Percent over the last year. Null where the fund has less than that. */
  oneYear: number | null;
  /** Percent a year. Null where the fund has not traded that long. */
  threeYears: number | null;
  fiveYears: number | null;
  /** The last year's payouts, as a percent of the latest close. */
  payout: number;
  /** The biggest drop from a high in the five years, as a percent: -24.5. */
  worstFall: number;
  /** The last finished day, YYYY-MM-DD. */
  day: string;
  /** About sixty points of the same five years, for the small line. */
  line: number[];
}

export interface FundList {
  funds: FundFigures[];
  /** Funds that did not answer this time. */
  missed: number;
}

const DAY_MS = 86_400_000;
const POINTS = 60;
const one = (n: number) => Math.round(n * 10) / 10;

interface Payouts {
  chart?: { result?: Array<{ meta?: { symbol?: string }; events?: { dividends?: Record<string, { amount?: number; date?: number } | null> } }> | null };
}

/** One fund's figures from the source's own answer. Null when it is for another name or has under two closes. */
export function fundFigures(fund: ListedFund, body: unknown, nowSeconds: number): FundFigures | null {
  const result = (body as Payouts | null)?.chart?.result?.[0];
  const series = parseAdjusted(body);
  const bars = parseChart(body);
  if (!series || !bars || result?.meta?.symbol !== fund.symbol) return null;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: bars.timezone, year: 'numeric', month: '2-digit', day: '2-digit' });
  const { dates, closes } = { dates: [...series.dates], closes: [...series.closes] };
  const price = new Map(bars.times.map((time, at) => [day.format(new Date(time * 1000)), bars.closes[at]!]));
  // A day still trading has no close yet.
  if (!lastDayFinished(bars, day, nowSeconds) && dates[dates.length - 1] === day.format(new Date(nowSeconds * 1000))) {
    dates.pop();
    closes.pop();
  }
  if (closes.length < 2) return null;
  const last = closes.length - 1;
  const end = Date.parse(dates[last]!);
  const latest = price.get(dates[last]!);
  if (!latest) return null;
  /** The close on the last trading day at least `years` back. */
  const back = (years: number): number | null => {
    const from = new Date(end);
    from.setUTCFullYear(from.getUTCFullYear() - years);
    let found: number | null = null;
    for (let at = 0; at <= last && Date.parse(dates[at]!) <= from.getTime(); at++) found = closes[at]!;
    return found;
  };
  const aYear = (start: number | null, years: number) => (start === null ? null : one((Math.pow(closes[last]! / start, 1 / years) - 1) * 100));
  const span = (end - Date.parse(dates[0]!)) / (365.25 * DAY_MS);
  let high = 0;
  let fall = 0;
  for (const close of closes) {
    high = Math.max(high, close);
    fall = Math.min(fall, close / high - 1);
  }
  const paid = Object.values(result.events?.dividends ?? {}).reduce((sum, paidOut) => {
    const at = (paidOut?.date ?? 0) * 1000;
    const amount = paidOut?.amount;
    return typeof amount === 'number' && Number.isFinite(amount) && at > end - 365 * DAY_MS && at <= end + DAY_MS ? sum + amount : sum;
  }, 0);
  const gap = Math.max(1, Math.floor(last / POINTS));
  return {
    ...fund,
    oneYear: aYear(back(1), 1),
    threeYears: aYear(back(3), 3),
    // The source's five years start a few days late, so the first close stands for the day five years back.
    fiveYears: span >= 4.95 ? aYear(closes[0]!, span) : null,
    payout: one((paid / latest) * 100),
    worstFall: one(fall * 100),
    day: dates[last]!,
    line: [...closes.filter((_, at) => at % gap === 0 && at !== last), closes[last]!].map((close) => one((close / closes[0]!) * 100)),
  };
}

const KEY = 'reference:etf-list:v1';
/** Asked for together, a few at a time, so one page does not open 45 reads at once. */
const AT_ONCE = 9;
/** A list with a fund missing is asked for again soon. */
const PART_KEEP_SECONDS = 10 * 60;

/** Every fund's figures, kept together under one name. Null when none could be read. */
export async function readFundList(fetchImpl: typeof fetch = fetch, now: () => number = Date.now): Promise<FundList | null> {
  const kept = await cacheGet<FundList>(KEY);
  if (kept) return kept;
  const seconds = now() / 1000;
  let keep = Number.POSITIVE_INFINITY;
  const read = async (fund: ListedFund): Promise<FundFigures | null> => {
    try {
      const res = await fetchImpl(chartAddress(fund.symbol, 'range=5y&interval=1d&events=div%2Csplits&includeAdjustedClose=true'), {
        headers: { 'User-Agent': 'Mozilla/5.0' },
        cache: 'no-store',
        signal: AbortSignal.timeout(6_000),
      });
      const body: unknown = res.ok ? await res.json() : null;
      const figures = fundFigures(fund, body, seconds);
      const bars = figures ? parseChart(body) : null;
      if (bars) keep = Math.min(keep, keepSeconds(bars, seconds));
      return figures;
    } catch {
      return null;
    }
  };
  const funds: FundFigures[] = [];
  for (let at = 0; at < LISTED_FUNDS.length; at += AT_ONCE) {
    const answers = await Promise.all(LISTED_FUNDS.slice(at, at + AT_ONCE).map(read));
    funds.push(...answers.filter((answer): answer is FundFigures => answer !== null));
    // A source that answered none of the first few is down: the rest would each wait their turn to fail.
    if (funds.length === 0) return null;
  }
  const list = { funds, missed: LISTED_FUNDS.length - funds.length };
  // These are finished days' figures, so an open session does not shorten them below half an hour.
  await cacheSet(KEY, list, list.missed ? PART_KEEP_SECONDS : Math.max(30 * 60, keep));
  return list;
}
