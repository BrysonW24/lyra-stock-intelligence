import type { CalendarDataset } from '@/lib/calendar-live';
import type { MarketContextSnapshot } from '@/lib/market-context';
import type { DashboardData } from '@/types/scanner';
import type { NewsNote, StoryHeadline } from './build-facts';
import type { CrossoverRead } from './crossovers';
import { catalystsForStory, previousUsClose, signalsForStory, snapshotForStory, type StoryPayload } from './load';
import { figureNewsThrough } from './figure-day';
import { ingestWorldEvents } from './world-events-server';

/** What the server sends the reader's browser for the story. Outside events are screened here, before they are sent. */
export function payloadForStory(input: {
  now: Date;
  data: DashboardData;
  snapshot: MarketContextSnapshot | null;
  calendar: CalendarDataset | null;
  news: StoryHeadline[];
  newsNotes?: NewsNote[];
  crossoverRead?: CrossoverRead;
  /** Provider-neutral seam. No source adapter is configured or called by this function. */
  worldEventCandidates?: unknown;
}): StoryPayload {
  const { now, data, snapshot, calendar, news, newsNotes, crossoverRead } = input;
  const signedIn = data.mode === 'supabase' && !data.unavailable;
  return {
    now: now.toISOString(),
    mode: data.mode,
    snapshot: snapshot ? snapshotForStory(snapshot) : null,
    signals: data.unavailable ? [] : signalsForStory(data),
    held: signedIn ? data.portfolio.map((h) => h.symbol.toUpperCase()) : [],
    watched: signedIn ? data.watchlist.map((w) => w.symbol.toUpperCase()) : [],
    catalysts: catalystsForStory(calendar),
    headlines: news,
    official: [],
    crossovers: crossoverRead?.crossovers ?? [],
    worldEvents: ingestWorldEvents(input.worldEventCandidates, now),
    crossoverStatus: crossoverRead?.status ?? 'unconfigured',
    newsNotes: newsNotes ?? [],
    // When prices lag a session, use the same prior close as the headline read.
    previousCloseAt: previousUsClose(figureNewsThrough(now, snapshot) ?? now),
  };
}
