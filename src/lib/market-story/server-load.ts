import 'server-only';
import { getDashboardData } from '@/lib/data';
import { getMarketContextLive } from '@/lib/market-context-live';
import { getCalendarEventsLive } from '@/lib/calendar-live';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { SupabaseLike } from '@/lib/subscribe-store';
import type { NewsNote } from './build-facts';
import { newsOfDay } from './day-news';
import { fetchNewsByDay, headlinesForStory, newsSince } from './load';
import { payloadForStory } from './payload';
import { readCrossovers } from './crossovers';
import { readWorldEventCandidates } from './world-event-cache';
import { readStoryPictures } from './server-pictures';

/**
 * Shared, server-owned source read for the default story and its optional explanation. `pictures` adds the
 * figures /story draws (server-pictures.ts): only the full page asks, so Home's card, Updates and the
 * explanation read nothing more than before.
 */
export async function loadStoryPayload({ pictures: withPictures = false }: { pictures?: boolean } = {}) {
  const now = new Date();
  const [data, snapshot, calendar, crossoverRead, worldEventCandidates] = await Promise.all([
    getDashboardData(),
    getMarketContextLive().catch(() => null),
    getCalendarEventsLive(now).catch(() => null),
    readCrossovers(),
    readWorldEventCandidates(),
  ]);

  // Read beside the news, so the pictures add no wait of their own.
  const picturesRead = withPictures ? readStoryPictures(data, snapshot, now).catch(() => undefined) : Promise.resolve(undefined);
  let news: ReturnType<typeof headlinesForStory> = [];
  let newsNotes: NewsNote[] = [];
  try {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const since = newsSince(now);
      const fetched = await fetchNewsByDay((from, to, limit) => newsOfDay(supabase as unknown as SupabaseLike, from, to, limit), since, now);
      news = headlinesForStory(fetched.rows);
      newsNotes = fetched.notes;
    } else {
      newsNotes = [{ kind: 'all' }];
    }
  } catch {
    news = [];
    newsNotes = [{ kind: 'all' }];
  }

  const pictures = await picturesRead;
  return { ...payloadForStory({ now, data, snapshot, calendar, news, newsNotes, crossoverRead, worldEventCandidates }), ...(pictures ? { pictures } : {}) };
}
