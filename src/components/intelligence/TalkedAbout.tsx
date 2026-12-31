import { ListCard, Tag, TickerRow } from '@/components/ScreenKit';
import { RowBar } from '@/components/ScreenKitPlan';
import type { NamePrice } from '@/components/intelligence/story-moves';
import { nameHref } from '@/components/intelligence/story-words';
import { formatNumber } from '@/lib/format';
import type { TickerHype } from '@/lib/intelligence';

/** Said because the counts fell when this changed: one story used to count again for every company it was fetched for, and for every outlet that ran it. */
const COUNTED_ONCE = ['Each story now counts once for each company it names.', 'The same headline from several outlets within 6 hours is one story.', 'Some were counted more than once before, so these counts are lower than they were.'];

/**
 * Who is being talked about most, as explore-intelligence-v3.html leads the page: each name with its price and the day's
 * move, over a bar for how many stories name it, so the gap between the first and the second is seen before it is read.
 * The longest bar is the most talked about. A count of news, never a score. A sample's counts are made up, so they have no days and nothing
 * is said of how they were counted.
 */
export function TalkedAbout({ names, companies, prices, sub, leftOut = 0, sample = false }: { names: readonly TickerHype[]; companies: Record<string, string>; prices: Record<string, NamePrice>; sub: string; leftOut?: number; sample?: boolean }) {
  const most = Math.max(...names.map(({ recentCount }) => recentCount));
  const foot = leftOut > 0 ? [`${leftOut} ${leftOut === 1 ? 'company has' : 'companies have'} only an older count, so ${leftOut === 1 ? 'it is' : 'they are'} left out.`, ...COUNTED_ONCE] : COUNTED_ONCE;
  return (
    <ListCard title="Most talked about" sub={sub} foot={sample ? undefined : foot}>
      {names.map(({ ticker, recentCount }) => (
        <TickerRow
          key={ticker}
          symbol={ticker}
          company={companies[ticker]}
          href={nameHref(ticker)}
          value={prices[ticker]?.value}
          sub={prices[ticker]?.sub}
          subTone={prices[ticker]?.tone}
          below={
            <div className="space-y-[6px] pb-[4px]">
              <RowBar share={most > 0 ? recentCount / most : 0} tone="own" />
              <span className="flex">
                <Tag kind="plain">{`${formatNumber(recentCount, 0)} ${recentCount === 1 ? 'story' : 'stories'}${sample ? '' : ' in 7 days'}`}</Tag>
              </span>
            </div>
          }
        />
      ))}
    </ListCard>
  );
}
