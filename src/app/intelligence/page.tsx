import { bookFor } from '@/lib/updates/book';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { IntelligenceFeed } from '@/components/intelligence/IntelligenceFeed';
import { NewsNotRead } from '@/components/intelligence/NewsNotRead';
import { priceCredit } from '@/components/intelligence/price-credit';
import { namePrices, storyMoves } from '@/components/intelligence/story-moves';
import { companyNames, leftOutOfRead, mostTalked, oneName } from '@/components/intelligence/story-words';
import { NothingSyncedYet } from '@/components/DataUnavailable';
import { getDashboardData } from '@/lib/data';
import { demoDashboardData } from '@/lib/demo-data';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { savedZone } from '@/lib/local-day-server';

export const metadata = { title: 'News that matters' };

/**
 * The news on the names Lyra scans, as explore-intelligence-v3.html draws it. The feed reads live worker rows
 * (the news snapshot and story counts); the labelled illustrative sample is only for a build with no
 * database. Every price and move is the scan's own, already read for the page. A failed read shows one red notice
 * and nothing stale. `?name=` shows one name's stories; a story opens on its own page, /intelligence/<story>.
 */
export default async function IntelligencePage({ searchParams }: { searchParams?: Promise<{ name?: string | string[] }> }) {
  const [data, intel, zone, query] = await Promise.all([
    getDashboardData(),
    getIntelligenceLive(),
    savedZone(),
    searchParams ?? Promise.resolve<{ name?: string | string[] }>({}),
  ]);
  // A sample headline is made up and months old: no company's real price or move sits beside it as if the story had moved it.
  const signals = intel.source === 'sample' ? [] : data.signals ?? [];
  const bySymbol = new Map(signals.map((signal) => [signal.symbol, signal]));
  // Only the names whose own price or move is printed: the ones talked about most, and the one name of a story about one.
  const printed = new Set([...mostTalked(intel.hypeMap).map(({ ticker }) => ticker), ...intel.feed.flatMap(({ tickers }) => (tickers.length === 1 ? tickers : []))]);

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-none xl:pb-6">
        <PageHeader title="News that matters" sub={intel.source === 'unavailable' ? 'Could not load' : 'On the names Lyra scans'} backHref="/" />
        {intel.source === 'unavailable' ? (
          // Try again on one name's stories comes back to that name.
          <NewsNotRead action="/intelligence" fields={{ name: oneName(query.name) }} />
        ) : intel.feed.length === 0 ? (
          <NothingSyncedYet what="news" />
        ) : (
          <IntelligenceFeed book={bookFor(data)} feed={intel.feed} hypeMap={intel.hypeMap} source={intel.source} updatedAt={intel.updatedAt} newestOnly={intel.newestOnly}
            zone={zone} names={companyNames(demoDashboardData.tickers, data.tickers)} prices={namePrices(signals, data.mode, printed)}
            priceFrom={priceCredit(signals, data.mode, printed)} leftOut={leftOutOfRead(intel.countedAt, bySymbol.keys())}
            moves={Object.fromEntries(intel.feed.map((item) => [item.id, storyMoves(item.tickers, bySymbol, data.mode)]))} />
        )}
      </div>
    </AppShell>
  );
}
