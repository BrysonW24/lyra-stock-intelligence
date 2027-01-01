import { storyHref } from '@/components/intelligence/story-words';
import { safeSourceUrl } from '@/components/SourceLink';
import { newYorkTime } from '@/components/tickers/TickerNews';
import { outletWords, publisherUnknown } from '@/lib/news/outlet-name';
import { readStories } from '@/lib/news/read-story-days';
import { newYorkDay, type StoryTag } from '@/lib/news/story-days';

/** One headline as a row shows it: never the story's own text. */
export interface TalkStory {
  title: string;
  outlet: string;
  /** "23 Dec, 2:20pm", on New York's clock. */
  when: string;
  day: string;
  /** The outlet's own page, or Lyra's page for a story kept with no web address. Null where neither is known. */
  href: string | null;
  external: boolean;
}

/** Each stored story with its link, in the same order. With the links unread the headlines still stand, unlinked. */
export async function talkStories(symbol: string, tags: readonly StoryTag[]): Promise<TalkStory[]> {
  const found = await readStories(symbol, tags);
  return tags.map((tag, place) => {
    const story = found?.[place]?.story ?? null;
    const outlet = safeSourceUrl(story?.sourceUrl);
    const label = story ?? { sourceName: tag.source, publisherUnknown: publisherUnknown(tag.source) };
    return {
      title: tag.headline, outlet: outletWords(label), when: newYorkTime(tag.published_at) ?? '', day: newYorkDay(tag.published_at) ?? '',
      href: outlet ?? (story ? storyHref(story.id, symbol, false, true) : null), external: outlet !== null,
    };
  });
}
