import { AppShell } from '@/components/AppShell';
import { Tag } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { MarketStoryCard } from '@/components/market-story/MarketStoryCard';
import { OtherReads, ReadSub } from '@/components/updates/DayReads';
import { getDashboardData } from '@/lib/data';
import { getMarketContextLive } from '@/lib/market-context-live';
import { figuresSession } from '@/lib/market-story/figure-day';
import { sessionLine, snapshotForStory } from '@/lib/market-story/load';

export const metadata = {
  title: 'Today in the market',
  description: 'One short account of the day, every line a stored fact with its source, a link back to it and the time it was read.',
};

export const dynamic = 'force-dynamic';

export default async function StoryPage() {
  const [data, market] = await Promise.all([getDashboardData(), getMarketContextLive()]);
  // The heading's day is the figures' own, so an old snapshot is never headed with today's session.
  const session = figuresSession(snapshotForStory(market));
  return (
    <AppShell data={data}>
      {/* A reading column up to laptop sizes; from 1280 the story is in two columns, up to 1160 wide (market-story-v3.html). */}
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:max-w-[1160px] xl:pb-6">
        {/* As market-story-v3.html: back to Home, the title, the session it tells, and the Sample mark on sample data. */}
        <div className="mb-3">
          <PageHeader title="Today in the market" sub={<ReadSub page="story" day={session ? sessionLine(session) : undefined} />} backHref="/" mark={data.mode === 'demo' ? <Tag kind="caution">Sample</Tag> : undefined} />
        </div>
        <MarketStoryCard full />
        <div className="mt-[12px]">
          <OtherReads page="story" without={data.mode === 'solo' ? ['full'] : []} />
        </div>
      </div>
    </AppShell>
  );
}
