import { coverageHref } from '@/components/tickers/coverage-href';
import { newsPageHref } from '@/components/tickers/news-page-href';
import { TalkCard, type TalkPick } from '@/components/tickers/TalkCard';
import { talkStories } from '@/components/tickers/talk-stories';
import { readStoryTags } from '@/lib/news/read-story-days';
import { daysAsked, lastDrawn } from '@/lib/news/read-talk';
import { readDayCounts } from '@/lib/news/read-usual-days';
import { daysRead, storiesRead } from '@/lib/news/story-days';
import { dayBars, daysBefore, TALK_SPANS } from '@/lib/news/talk';
import { lastCounted, talkDays } from '@/lib/news/talk-days';
import { dayOfCounting, USUAL_OVER_DAYS, usualFigure, usualProgress } from '@/lib/news/usual-days';

/** The headlines the card shows for one day. */
const SHOWN = 3;

/**
 * The stock page's "In the news" with its count. Null where this name's stories are not counted, or the count did not
 * load, and the page then shows the headlines alone. A day's own count comes first: a quiet last day shows the three
 * newest headlines whatever their day, each with its own date.
 */
export async function StockTalk({ symbol, now = new Date() }: { symbol: string; now?: Date }) {
  const [counts, read] = await Promise.all([readDayCounts([symbol], daysAsked(TALK_SPANS['3M'] + USUAL_OVER_DAYS), now), readStoryTags(symbol)]);
  const saved = counts.status === 'read' ? counts.counts.get(symbol)! : null;
  const last = saved ? lastCounted(saved) : null;
  if (!saved || !last) return null;

  const end = lastDrawn(last, now);
  const days = talkDays(saved, daysBefore(end, TALK_SPANS['3M'] - 1), end);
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
  const picks: TalkPick[] = picked.map((one) => {
    const outside = one.unusual && !held.includes(one.day);
    // A count can arrive before the headline read catches up. Only older dates have expired.
    const expired = outside && held.length > 0 && held.every((date) => date > one.day);
    return {
      place: one.place, day: one.day, stories: one.stories, usual: one.usual,
      readDays: outside ? 0 : one.unusual ? 1 : held.length,
      headlines: !read || read.status === 'unavailable' ? 'unread' : expired ? 'gone' : tagsOf(one).map((tag) => rows.get(tag)!),
    };
  });
  const { usual } = days[latest]!;
  return (
    <TalkCard
      symbol={symbol} bars={dayBars(days)} picks={picks} usual={usual} usualSaid={usual === null ? usualProgress(dayOfCounting(last, saved)) : usualFigure(usual)}
      coverageHref={coverageHref(symbol)} loudHref={newsPageHref(symbol)}
    />
  );
}
