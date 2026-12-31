import asxSessions from '../../contracts/asx-market-days.json';
import sessions from '../../contracts/us-market-days.json';

/**
 * The days each exchange is shut, and counting the days it trades. One place, so a rule that asks "how many
 * trading days old is this price" and the pages that name the last session read the same calendar.
 *
 * US: the NYSE full closes, read from https://www.nyse.com/markets/hours-calendars on 2026-12-11 (the page lists
 * 2026, 2027 and 2028; New Year's Day 2028 falls on a Saturday and is not observed, so Friday 31 December 2027
 * trades).
 * ASX: the cash market's CLOSED days, read from the ASX trading calendar
 * (https://www.asx.com.au/markets/market-resources/trading-hours-calendar/cash-market-trading-hours/trading-calendar)
 * on 2026-12-21, which lists 2026 and 2027 only. ANZAC Day 2027 (Monday 26 April, the substitute) is OPEN there, and
 * ANZAC Day 2026 falls on a Saturday. Early closes (14:10 Sydney, 13:00 New York) are trading days.
 * Outside a list only weekends are skipped, so each list has an end past which it is not known.
 * Both lists live in contracts/, where the nightly jobs read them too (workers/stock_scanner/trading_days.py).
 */

/** Early closes (13:00 New York), same source and coverage as the holidays. */
export const US_MARKET_HALF_DAYS: ReadonlySet<string> = new Set(sessions.shortSessions);

/** Normal trading ends at 14:10 Sydney on these days (ASX calendar above, checked 28 Dec 2026). */
export const ASX_MARKET_HALF_DAYS: ReadonlySet<string> = new Set(asxSessions.shortSessions);

const NY = 'America/New_York';
const nyFormatter = new Intl.DateTimeFormat('en-US', { timeZone: NY, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', weekday: 'short' });

export function nyParts(d: Date): { date: string; minutes: number; weekday: string } {
  const f = nyFormatter.formatToParts(d);
  const get = (t: string) => f.find((p) => p.type === t)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')), weekday: get('weekday') };
}

/** The cash close on `date` (16:00 New York, 13:00 on a half-day), as an instant. */
export function closeOn(date: string): Date {
  const [y, m, d] = date.split('-').map(Number);
  const hour = US_MARKET_HALF_DAYS.has(date) ? 13 : 16;
  for (const hourUtc of [hour + 4, hour + 5]) {
    const candidate = new Date(Date.UTC(y, m - 1, d, hourUtc));
    if (nyParts(candidate).minutes === hour * 60) return candidate;
  }
  return new Date(Date.UTC(y, m - 1, d, hour + 5));
}

const sydneyClock = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });

/** An exchange's own day and minutes past midnight at an instant. */
export function clockOn(at: Date, exchange: Exchange): { date: string; minutes: number } {
  if (exchange === 'US') return nyParts(at);
  const parts = sydneyClock.formatToParts(at);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return { date: `${get('year')}-${get('month')}-${get('day')}`, minutes: Number(get('hour')) * 60 + Number(get('minute')) };
}

/** Minutes past midnight, on the exchange's own clock, that a short session ends. */
export const SHORT_CLOSE: Record<Exchange, number> = { US: 13 * 60, ASX: 14 * 60 + 10 };

/** When normal trading ends on `date`, as an instant: `closeOn` for New York, and 16:00 Sydney (14:10 on a short day) for the ASX. */
export function closeOf(date: string, exchange: Exchange): Date {
  if (exchange === 'US') return closeOn(date);
  const [y, m, d] = date.split('-').map(Number);
  const minutes = ASX_MARKET_HALF_DAYS.has(date) ? SHORT_CLOSE.ASX : 16 * 60;
  // Sydney is 11 hours ahead of UTC in summer time and 10 the rest of the year.
  const summer = new Date(Date.UTC(y, m - 1, d, 0, minutes - 11 * 60));
  return clockOn(summer, 'ASX').minutes === minutes ? summer : new Date(Date.UTC(y, m - 1, d, 0, minutes - 10 * 60));
}

export const US_MARKET_HOLIDAYS: ReadonlySet<string> = new Set(sessions.closed);

export const ASX_MARKET_HOLIDAYS: ReadonlySet<string> = new Set(asxSessions.closed);

/** The last day each list is known for. Past it a holiday would count as a trading day. */
export const US_MARKET_CALENDAR_START = sessions.start;
export const US_MARKET_CALENDAR_END = sessions.end;
export const ASX_MARKET_CALENDAR_START = asxSessions.start;
export const ASX_MARKET_CALENDAR_END = asxSessions.end;

export type Exchange = 'US' | 'ASX';

/** The exchange a ticker trades on: .AX is the ASX, anything else is read as a US listing. */
export const exchangeOf = (symbol: string): Exchange => (symbol.toUpperCase().endsWith('.AX') ? 'ASX' : 'US');

const HOLIDAYS: Record<Exchange, ReadonlySet<string>> = { US: US_MARKET_HOLIDAYS, ASX: ASX_MARKET_HOLIDAYS };

/** YYYY-MM-DD is a day the exchange trades: not a weekend, not on its holiday list. */
export function isTradingDayOn(date: string, exchange: Exchange): boolean {
  const [y, m, d] = date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d));
  // Date.UTC rolls impossible dates into another month. Never call those sessions.
  if (!Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== date) return false;
  const dow = day.getUTCDay();
  return dow !== 0 && dow !== 6 && !HOLIDAYS[exchange].has(date);
}

/** Trading days from `from` to `to` (YYYY-MM-DD), not counting `from` itself, counting `to`. */
export function tradingDaysBetween(from: string, to: string, exchange: Exchange): number {
  let count = 0;
  const cursor = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (cursor < end) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    if (isTradingDayOn(cursor.toISOString().slice(0, 10), exchange)) count += 1;
  }
  return count;
}

const CALENDAR_END: Record<Exchange, string> = { US: US_MARKET_CALENDAR_END, ASX: ASX_MARKET_CALENDAR_END };

/**
 * Sessions the exchange held strictly between two days (YYYY-MM-DD): days it traded that are neither of them.
 * Friday to Monday is 0, and so is the day before a holiday to the day after it. Null when `to` is past the
 * list's end, where a holiday cannot be told from a day it traded.
 */
export function tradingDaysSkipped(from: string, to: string, exchange: Exchange): number | null {
  if (to > CALENDAR_END[exchange]) return null;
  return Math.max(0, tradingDaysBetween(from, to, exchange) - (isTradingDayOn(to, exchange) ? 1 : 0));
}

/** No assumption about holidays outside the dated exchange calendars. */
export function adjacentSessions(from: string, to: string, exchange: Exchange): boolean {
  const start = exchange === 'ASX' ? ASX_MARKET_CALENDAR_START : US_MARKET_CALENDAR_START;
  return from >= start && from < to && isTradingDayOn(from, exchange) && isTradingDayOn(to, exchange)
    && tradingDaysSkipped(from, to, exchange) === 0;
}
