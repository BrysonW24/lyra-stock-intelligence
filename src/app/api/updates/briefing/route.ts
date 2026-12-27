import { NextRequest, NextResponse } from 'next/server';
import { clientIp } from '@/lib/api/ai-guard';
import { rateLimitShared } from '@/lib/ratelimit';
import { loadBriefingCopies, loadBriefingCopy, putBack } from '@/lib/updates/saved-briefing';
import { SESSION_RE, StoreUnavailableError, listBriefingDates, loadBriefing, loadRecentBriefings, updatesAvailable, type StoredBriefing } from '@/lib/updates/store';
import { todayHere } from '@/lib/today-here';
import { savedZone } from '@/lib/local-day-server';

export const dynamic = 'force-dynamic';

/** Recent briefings' sources count as covered for this many days (the worker's repeat check). */
const COVERED_DAYS = 7;
const MAX_COVERED = 400;
const MAX_HEADLINES = 60;

/**
 * What the app holds for the evening briefing - asked by the writer before it researches
 * (workers/stock_scanner/free_evening_briefing.py): whether the date in `?date=` has its briefing,
 * the source URLs recent briefings cited (so no page is written up twice in a week) and their
 * headlines. Public market-news metadata, nothing about any reader.
 *
 * WITH THE SHARED STORE AWAY it answers from the database (src/lib/updates/saved-briefing.ts), which holds
 * only the evenings published while the store was away. `savedOnly` tells the writer so: stories from before
 * that cannot be checked for a repeat. When the store answers again, those evenings are put back into it.
 */
export async function GET(request: NextRequest) {
  if (!updatesAvailable()) return NextResponse.json({ ok: false, reason: 'not_configured' }, { status: 503 });
  const limited = await rateLimitShared(`ip:${clientIp(request)}`, { scope: 'updates_briefing', capacity: 30, windowMs: 60_000 });
  if (!limited.allowed) {
    return NextResponse.json({ ok: false, reason: 'rate_limited' }, { status: 429, headers: { 'Retry-After': String(limited.retryAfterSec) } });
  }
  const date = request.nextUrl.searchParams.get('date');
  if (date !== null && !SESSION_RE.test(date)) return NextResponse.json({ ok: false, reason: 'bad_request' }, { status: 400 });

  try {
    const dates = await putBack(await listBriefingDates());
    const published = date !== null && (await loadBriefing(date)) !== null;
    return NextResponse.json(await told(date, published, dates[0] ?? null, await loadRecentBriefings(Math.min(dates.length, COVERED_DAYS + 2))));
  } catch (error) {
    if (error instanceof StoreUnavailableError) return NextResponse.json({ ok: false, reason: 'not_configured' }, { status: 503 });
    // The store is there and did not answer. A database that could not say either is an error, never "not published".
    const [own, saved] = await Promise.all([date === null ? null : loadBriefingCopy(date), loadBriefingCopies(COVERED_DAYS + 2)]);
    if (own === 'unreadable' || saved === 'unreadable') return NextResponse.json({ ok: false, reason: 'error' }, { status: 500 });
    return NextResponse.json({ ...(await told(date, own !== null, saved[0]?.date ?? null, saved)), savedOnly: true });
  }
}

/** The answer, from the newest briefings held: what the last week's cited, and under which headlines. */
async function told(date: string | null, published: boolean, latest: string | null, newest: StoredBriefing[]) {
  const since = date ?? latest ?? todayHere(new Date(), await savedZone());
  const floor = new Date(`${since}T00:00:00Z`);
  floor.setUTCDate(floor.getUTCDate() - COVERED_DAYS);
  const recent = newest.filter((briefing) => briefing.date >= floor.toISOString().slice(0, 10));
  const covered: string[] = [];
  const headlines: string[] = [];
  for (const briefing of recent) {
    const items = Array.isArray(briefing.payload.items) ? (briefing.payload.items as Array<Record<string, unknown>>) : [];
    for (const item of items) {
      const headline = typeof item.headline === 'string' ? item.headline : '';
      if (headline && headlines.length < MAX_HEADLINES) headlines.push(`${headline} (${briefing.date})`);
      const sources = Array.isArray(item.sources) ? (item.sources as Array<Record<string, unknown>>) : [];
      for (const source of sources) {
        if (typeof source.url === 'string' && source.url && covered.length < MAX_COVERED) covered.push(source.url);
      }
    }
  }
  return { ok: true, date, published, latest, covered, headlines };
}
