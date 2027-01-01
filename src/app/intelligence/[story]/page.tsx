import { AppShell } from '@/components/AppShell';
import { Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { IntelligenceStory, NAMES_AT_FIRST } from '@/components/intelligence/IntelligenceStory';
import { NewsNotRead } from '@/components/intelligence/NewsNotRead';
import { priceCredit } from '@/components/intelligence/price-credit';
import { namePrices, storyMoves } from '@/components/intelligence/story-moves';
import { FROM_TICKER, companyNames, dayName, nameHref, oneName, storyHref, timeOf } from '@/components/intelligence/story-words';
import { getDashboardData } from '@/lib/data';
import { demoDashboardData } from '@/lib/demo-data';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { DEFAULT_DAY_ZONE, localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { development } from '@/lib/news/development';
import { outletWords } from '@/lib/news/outlet-name';
import { readStoredDevelopment, readStoredStory } from '@/lib/news/stored-story';
import { readScanLines } from '@/lib/watch-lines';

export const metadata = { title: 'Story' };

interface StoryQuery {
  names?: string | string[];
  name?: string | string[];
  from?: string | string[];
}

/**
 * One story from the news read, opened from /intelligence, as explore-intelligence-v3.html draws it (frame 1b).
 * It reads the same news as the feed, then the stored stories, so one the feed has moved past still opens. A story no
 * longer kept says so rather than showing nothing.
 * Opened from one name's stories (?name=NVDA), its back arrow, Show all and Try again keep that name: in the
 * iOS shell the arrow is the only way back. Opened from the name's own page (&from=ticker), the arrow returns there.
 */
export default async function IntelligenceStoryPage({
  params,
  searchParams,
}: {
  params: Promise<{ story: string }>;
  searchParams?: Promise<StoryQuery>;
}) {
  const [{ story }, query, data, intel, saved] = await Promise.all([
    params,
    searchParams ?? Promise.resolve<StoryQuery>({}),
    getDashboardData(),
    getIntelligenceLive(),
    savedZone(),
  ]);
  const zone = saved ?? DEFAULT_DAY_ZONE;
  const name = oneName(query.name);
  const allNames = query.names === 'all';
  const fromTicker = name !== null && query.from === FROM_TICKER;
  // The address may arrive encoded or not; a story's own id is letters, digits and dashes either way.
  const inFeed = intel.source === 'unavailable' ? undefined : intel.feed.find((entry) => entry.id === story || encodeURIComponent(entry.id) === story);
  const kept = intel.source === 'live' && !inFeed ? await readStoredStory(story) : null;
  const item = inFeed ?? (kept?.status === 'read' ? kept.story : null) ?? undefined;
  const linked = item && intel.source === 'live' ? await readStoredDevelopment(item) : [];
  const timeline = item && intel.source === 'live' ? development(item, [...intel.feed, ...linked ?? []], intel.updatedAt) : [];
  const failed = intel.source === 'unavailable' || kept?.status === 'unavailable';
  const time = item ? timeOf(item.publishedAt, zone) : '';
  const sub = item
    ? `${outletWords(item)} · ${dayName(localDayIso(new Date(item.publishedAt), zone))}${time ? `, ${time}` : ''}`
    : failed ? 'Could not load' : 'Not in the latest read';

  // The rows on screen only: their closes are the ones the scan was scored from, and the page does not wait for them.
  const listed = new Set(allNames ? item?.tickers : item?.tickers.slice(0, NAMES_AT_FIRST));
  // Nor does a sample headline get a real price or move: it is made up, so it moved nothing.
  const signals = intel.source === 'sample' ? [] : data.signals ?? [];
  // An example's price is made up, so it gets no real line beside it.
  const scanned = data.mode === 'demo' ? [] : signals.filter((signal) => listed.has(signal.symbol) && !signal.sample);

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:pb-6">
        {fromTicker ? (
          <PageHeader title="Story" sub={sub} backHref={`/tickers/${encodeURIComponent(name)}`} backPrefetch={false} />
        ) : (
          <PageHeader title="Story" sub={sub} backHref={name ? nameHref(name) : '/intelligence'} />
        )}
        {failed ? (
          <NewsNotRead action={storyHref(story)} fields={{ name, from: fromTicker ? FROM_TICKER : null, names: allNames ? 'all' : null }} />
        ) : item ? (
          <IntelligenceStory item={item} timeline={timeline} timelineIncomplete={linked === null} source={intel.source === 'sample' ? 'sample' : 'live'} names={companyNames(demoDashboardData.tickers, data.tickers)}
            prices={namePrices(signals, data.mode, listed)} priceFrom={priceCredit(signals, data.mode, listed)}
            moves={storyMoves(item.tickers, new Map(signals.map((signal) => [signal.symbol, signal])), data.mode)}
            lines={data.unavailable || scanned.length === 0 ? undefined : readScanLines({ ...data, signals: scanned })}
            allNames={allNames} name={name} fromTicker={fromTicker} updatedAt={intel.updatedAt} zone={zone} />
        ) : (
          <Notice kind="caution" headline="This story is not in the latest read." lines={['Lyra keeps a story for about 10 days, so an older one drops off.']} />
        )}
      </div>
    </AppShell>
  );
}
