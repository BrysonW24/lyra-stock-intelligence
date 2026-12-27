import { coverageHref } from '@/components/tickers/coverage-href';
import { newsPageHref } from '@/components/tickers/news-page-href';
import { TalkCard, type TalkPick } from '@/components/tickers/TalkCard';
import { talkStories } from '@/components/tickers/talk-stories';
import { readStoryTags } from '@/lib/news/read-story-days';
import { lastDrawn, readStoryCounts, yesterdayInNewYork } from '@/lib/news/read-talk';
import { daysRead, storiesRead } from '@/lib/news/story-days';
import { dayBars, daysBefore, lastCounted, readBefore, TALK_SPANS, talkDays, USUAL_OVER } from '@/lib/news/talk';

/** The headlines the card shows for one day. */
const SHOWN = 3;

/**
 * The stock page's "In the news" with its count. Null where this name's stories are not counted, or the count did not
 * load, and the page then shows the headlines alone. A day's own count comes first: a quiet last day shows the three
 * newest headlines whatever their day, each with its own date.
 */
export async function StockTalk({ symbol, now = new Date() }: { symbol: string; now?: Date }) {
  const to = yesterdayInNewYork(now);
  const [counts, read] = await Promise.all([readStoryCounts([symbol], daysBefore(to, TALK_SPANS['3M'] + USUAL_OVER)), readStoryTags(symbol)]);
  const counted = typeof counts === 'string' ? undefined : counts.get(symbol.toUpperCase());
  const last = counted ? lastCounted(counted) : null;
  if (!counted || !last) return null;

  const end = lastDrawn(last, now);
  const days = talkDays(counted, daysBefore(end, TALK_SPANS['3M'] - 1), end);
  const latest = days.findIndex(({ day }) => day === last);
  // Counted once, long ago: the picture would be one grey band.
  if (latest < 0) return null;

  const held = read?.status === 'read' ? daysRead(read.readAt, now) : [];
  const stories = read?.status === 'read' ? storiesRead(read.tags, held) : [];
  const picked = days.flatMap((day, place) => ((day.unusual || place === latest) && day.stories !== null ? [{ ...day, stories: day.stories, place }] : []));
  const tagsOf = ({ day, place, unusual }: (typeof picked)[number]) => (place === latest && !unusual ? stories : stories.filter((story) => story.day === day)).slice(0, SHOWN);
  // One read for every day's links: the picks share it.
  const wanted = [...new Set(picked.flatMap(tagsOf))];
  const rows = new Map((await talkStories(symbol, wanted)).map((story, place) => [wanted[place]!, story]));
  const picks: TalkPick[] = picked.map((one) => ({
    place: one.place, day: one.day, stories: one.stories, usual: one.usual,
    headlines: !read || read.status === 'unavailable' ? 'unread' : one.unusual && !held.includes(one.day) ? 'gone' : tagsOf(one).map((tag) => rows.get(tag)!),
  }));
  return <TalkCard symbol={symbol} bars={dayBars(days)} picks={picks} usual={days[latest]!.usual} read={readBefore(counted, last)} coverageHref={coverageHref(symbol)} loudHref={newsPageHref(symbol)} />;
}
