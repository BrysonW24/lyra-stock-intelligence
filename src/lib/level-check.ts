import {
  ASX_MARKET_CALENDAR_END, ASX_MARKET_CALENDAR_START, clockOn, closeOf, exchangeOf, isTradingDayOn,
  US_MARKET_CALENDAR_END, US_MARKET_CALENDAR_START, type Exchange,
} from '@/lib/market-calendar';

/**
 * When a price level is looked at. The hourly scan compares a level with each hourly close of its own exchange, and
 * leaves out a level set at or after that close (`_level_active_at_close` in workers/stock_scanner/alert_engine.py).
 * These are the same hours as `bar_end` in workers/stock_scanner/market_hours.py.
 */
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const OPENS: Record<Exchange, number> = { US: 9 * 60 + 30, ASX: 10 * 60 };
const KNOWN: Record<Exchange, [from: string, to: string]> = {
  US: [US_MARKET_CALENDAR_START, US_MARKET_CALENDAR_END],
  ASX: [ASX_MARKET_CALENDAR_START, ASX_MARKET_CALENDAR_END],
};

/** Every hourly close of one day, in order: an hour after the open and each hour on, the last at the market's close. */
function closesOn(date: string, exchange: Exchange): number[] {
  const [from, to] = KNOWN[exchange];
  if (date < from || date > to || !isTradingDayOn(date, exchange)) return [];
  const end = closeOf(date, exchange).getTime();
  const open = end - (clockOn(new Date(end), exchange).minutes - OPENS[exchange]) * 60_000;
  const closes: number[] = [];
  for (let at = open + HOUR; at < end; at += HOUR) closes.push(at);
  return [...closes, end];
}

/** The close of the hourly bar that began at `start`, or null when no session was on. A bar stamped at the close is that close. */
export function closeOfBar(symbol: string, start: string): string | null {
  const at = Date.parse(start);
  if (!Number.isFinite(at)) return null;
  const exchange = exchangeOf(symbol);
  const closes = closesOn(clockOn(new Date(at), exchange).date, exchange);
  const end = closes.at(-1);
  if (end === undefined || at < closes[0]! - HOUR || at > end) return null;
  return new Date(Math.min(at + HOUR, end)).toISOString();
}

/** The first hourly close after an instant, or null past the days the calendar is known for. */
export function nextClose(symbol: string, after: number): string | null {
  const exchange = exchangeOf(symbol);
  // The longest closure on either list is under ten days.
  for (let day = 0; day < 10; day += 1) {
    const close = closesOn(clockOn(new Date(after + day * DAY), exchange).date, exchange).find((at) => at > after);
    if (close !== undefined) return new Date(close).toISOString();
  }
  return null;
}

export type LevelCheck = {
  /** The last hourly close read since the level was set, or null when there has been none. */
  last: string | null;
  /** The next hourly close to read, or null past the days the calendar is known for. */
  next: string | null;
  /** That close has passed and the scan has not read it yet. */
  due: boolean;
};

/**
 * `barAt` is the start of the newest hourly bar the scan saved for this name; `setAt` is when the level was set. Null
 * with no bar to go by: the scan may not cover the name, or its record was not read, so nothing is said of either.
 */
export function levelCheck({ symbol, barAt, setAt }: { symbol: string; barAt?: string | null; setAt?: string | null }, now: number): LevelCheck | null {
  const read = barAt ? closeOfBar(symbol, barAt) : null;
  if (!read) return null;
  const set = setAt ? Date.parse(setAt) : Number.NaN;
  const last = set >= Date.parse(read) ? null : read;
  // With nothing read since it was set, the first close that can count is the first one after it was set.
  const next = nextClose(symbol, last ? Date.parse(last) : set);
  return { last, next, due: next !== null && Date.parse(next) <= now };
}
