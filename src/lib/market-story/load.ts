import { openingOutlet, publisherUnknown } from '@/lib/news/outlet-name';
import { moveSession } from '@/lib/home-words';
import { dayLabel } from '@/lib/local-day';
import { reportAddress } from '@/lib/market-story/distinct-reports';
import type { DashboardData } from '@/types/scanner';
import type { MarketContextSnapshot } from '@/lib/market-context';
import type { CalendarDataset } from '@/lib/calendar-live';
import type { NewsNote, StoryCatalyst, StoryHeadline, StoryInputs, StorySignal, StorySnapshot } from './build-facts';
import type { StoryPictures } from './pictures';
import { closeOn, nyParts, US_MARKET_CALENDAR_END, US_MARKET_HOLIDAYS } from '@/lib/market-calendar';
import { changeFields } from '@/lib/score-comparison';

/**
 * What the server sends: StoryInputs with plain-JSON values. The reader's browser adds the zone and composes.
 * `pictures` are the figures /story draws beside the facts (pictures.ts); a reply without them draws the facts alone.
 */
export type StoryPayload = Omit<StoryInputs, 'now' | 'timeZone'> & { now: string; mode: DashboardData['mode']; pictures?: StoryPictures };

const upper = (s: string): string => s.toUpperCase();

// The NYSE full closes live in market-calendar.ts, which also holds the ASX's, so every rule reads one calendar.
export const isTradingDay = (date: string): boolean => {
  const [y, m, d] = date.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dow !== 0 && dow !== 6 && !US_MARKET_HOLIDAYS.has(date);
};

export const shiftDay = (date: string, by: number): string => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + by)).toISOString().slice(0, 10);
};

export { closeOn, US_MARKET_CALENDAR_END };

/**
 * The cutoff for headlines: the US close BEFORE the session the story describes. The session
 * described is the one now running or most recently closed (from 09:30 New York on a trading day;
 * before that, on a weekend or on a holiday, the last completed one). Headlines that could explain
 * its moves were published during it or after the close before it, so a headline older than that
 * close cannot be told as the reason. After today's close the session is today's and the cutoff is
 * yesterday's close; on a Monday morning in Sydney the session is Friday's and the cutoff Thursday's.
 * Holidays are known for 2026 and 2027 only; beyond that only weekends are skipped.
 */
export function previousUsClose(now: Date): string {
  const p = nyParts(now);
  let session = p.date;
  if (!isTradingDay(session) || p.minutes < 9 * 60 + 30) {
    session = shiftDay(session, -1);
    while (!isTradingDay(session)) session = shiftDay(session, -1);
  }
  let before = shiftDay(session, -1);
  while (!isTradingDay(before)) before = shiftDay(before, -1);
  return closeOn(before).toISOString();
}

/** The session the story describes (see previousUsClose), and whether its cash close has passed. */
export function storySession(now: Date): { date: string; closed: boolean } {
  const p = nyParts(now);
  let session = p.date;
  if (!isTradingDay(session) || p.minutes < 9 * 60 + 30) {
    session = shiftDay(session, -1);
    while (!isTradingDay(session)) session = shiftDay(session, -1);
  }
  return { date: session, closed: now.getTime() >= closeOn(session).getTime() };
}

/** The last US session whose cash close has passed: the one before, while today's is still running. */
export function lastCompletedSession(now: Date): string {
  const session = storySession(now);
  return session.closed ? session.date : previousUsClose(now).slice(0, 10);
}

/** The session the story's figures are from: "Wed 16 Dec, at the US close", or "..., US session open" while it runs. */
export function sessionLine(session: { date: string; closed?: boolean }): string {
  const day = dayLabel(session.date);
  if (session.closed === undefined) return day;
  return `${day}, ${session.closed ? 'at the US close' : 'US session open'}`;
}

/** Where the news query starts: the cutoff, less a margin for a clock that is a little off. Not a fixed number of hours. */
export function newsSince(now: Date, marginHours = 2): string {
  return new Date(new Date(previousUsClose(now)).getTime() - marginHours * 3_600_000).toISOString();
}

export interface NewsRow { payload?: { original_url?: string } | null; tickers?: string[]; title: string | null; source: string | null; source_domain?: string | null; url: string | null; published_at: string | null }
/** UTC-day windows from `since` to `now`, newest first, at most `maxDays`. */
export function newsDayWindows(since: string, now: Date, maxDays = 10): Array<{ from: string; to: string }> {
  const out: Array<{ from: string; to: string }> = [];
  const floor = Date.parse(since);
  let to = now.getTime() + 1;
  while (to > floor && out.length < maxDays) {
    const dayStart = Math.floor((to - 1) / 86_400_000) * 86_400_000;
    const from = Math.max(dayStart, floor);
    out.push({ from: new Date(from).toISOString(), to: new Date(to).toISOString() });
    to = from;
  }
  return out;
}

/**
 * Headlines for the story, a day at a time. One query for the whole window and a limit would cut a
 * busy table at its newest rows and drop the session day that explains the move; each UTC day gets
 * its own newest-first limit instead. Expected volume is tens to low hundreds of outlet headlines a
 * day, so the limit is 200. A day that returns exactly the limit is said so (never silently cut), and
 * a day that cannot be read is logged (day and error text, no rows) and named in the notes, so the
 * story never presents a day it could not read as a quiet one.
 */
export const NEWS_PER_DAY_LIMIT = 200;
export async function fetchNewsByDay(
  query: (from: string, to: string, limit: number) => Promise<NewsRow[]>,
  since: string,
  now: Date,
  log: (message: string) => void = (m) => console.error(m),
): Promise<{ rows: NewsRow[]; notes: NewsNote[] }> {
  const windows = newsDayWindows(since, now);
  const notes: NewsNote[] = [];
  const days = await Promise.all(
    windows.map(async (w) => {
      const day = w.from.slice(0, 10); // UTC day, for the server log only
      const at = new Date((Date.parse(w.from) + Date.parse(w.to)) / 2).toISOString();
      try {
        const found = await query(w.from, w.to, NEWS_PER_DAY_LIMIT);
        if (found.length >= NEWS_PER_DAY_LIMIT) notes.push({ kind: 'cut', at, limit: NEWS_PER_DAY_LIMIT });
        return found;
      } catch (error) {
        log(`market-story: news query failed for ${day}: ${error instanceof Error ? error.message : 'unknown error'}`);
        notes.push({ kind: 'unread', at });
        return [] as NewsRow[];
      }
    }),
  );
  const seen = new Set<string>();
  const rows = days.flat().filter((row) => {
    if (!row.url) return false;
    // Preserve changed-title versions of one permalink for correction review.
    // Exact copies still count once; a rolling page also keeps distinct posts.
    const url = reportAddress(row.url);
    const key = JSON.stringify([url?.href ?? row.url, row.source, row.title]);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return { rows, notes: notes.sort((a, b) => (a.at ?? '').localeCompare(b.at ?? '')) };
}

export function snapshotForStory(snapshot: MarketContextSnapshot): StorySnapshot {
  return {
    capturedAt: snapshot.capturedAt,
    source: snapshot.source,
    regime: snapshot.regime,
    sp500ChangePct: snapshot.sp500ChangePct,
    nasdaqChangePct: snapshot.nasdaqChangePct,
    dowChangePct: snapshot.dowChangePct,
    vixPrice: snapshot.vixPrice,
    vixChangePct: snapshot.vixChangePct,
    oilChangePct: snapshot.oilChangePct,
    yield10yChangePct: snapshot.yield10yChangePct,
    goldChangePct: snapshot.goldChangePct,
    days: snapshot.days,
    movingAt: snapshot.movingAt,
  };
}

export function signalsForStory(data: DashboardData): StorySignal[] {
  return data.signals.map((s) => ({
    symbol: s.symbol,
    companyName: s.companyName,
    score: s.score,
    ...changeFields(s),
    status: String(s.status),
    priceChange1d: s.priceChange1d,
    move: moveSession(s),
    scoreDay: s.scoredDay ?? null,
    lastUpdated: s.lastUpdated,
    // A daily row's time is when Lyra read it; a stored scan's is its price's own.
    readAt: s.scoredDay ? s.lastUpdated : null,
    dataSource: s.sample || data.mode === 'demo' ? 'sample' : 'live',
    ...(s.late ? { late: true as const } : {}),
  }));
}

export function catalystsForStory(calendar: CalendarDataset | null): StoryCatalyst[] {
  if (!calendar || calendar.unavailable) return [];
  return calendar.events.map((e) => ({
    id: e.id,
    title: e.title,
    date: e.date,
    // Only the Reserve Bank's and the Fed's own published schedules are confirmed. Finnhub gives a results day with no
    // word on whether the company has named it, so it is expected.
    dateConfidence: e.source?.dayOnly ? 'confirmed' : 'expected',
    tickers: e.ticker ? [upper(e.ticker)] : [],
    category: e.type,
    dataSource: calendar.source === 'live' ? 'live' : 'sample',
    // A schedule checked on a day, at no recorded time, has no read time to show.
    readAt: e.source?.dayOnly ? null : (e.source?.readAt ?? null),
  }));
}

/** Only an https link is kept: a headline with no safe page to open cannot be traced, so it is not told. */
export function headlinesForStory(rows: readonly NewsRow[]): StoryHeadline[] {
  const out: StoryHeadline[] = [];
  for (const row of rows) {
    const { title, source, url, published_at: at } = row;
    if (!title || !source || !url || !at) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) continue;
    } catch {
      continue;
    }
    const opensAt = openingOutlet(source, row.source_domain, url);
    out.push({
      headline: title, source, url, at,
      ...(row.tickers ? { tickers: row.tickers } : {}),
      ...(typeof row.payload?.original_url === 'string' ? { originalUrl: row.payload.original_url } : {}),
      ...(opensAt ? { opensAt } : {}),
      ...(publisherUnknown(source, row.source_domain, url) ? { publisherUnknown: true } : {}),
    });
  }
  return out;
}
