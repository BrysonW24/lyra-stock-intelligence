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
 * The longest bar is the most talked about. A count of news, never a score.
 */
export function TalkedAbout({ names, companies, prices, sub, leftOut = 0 }: { names: readonly TickerHype[]; companies: Record<string, string>; prices: Record<string, NamePrice>; sub: string; leftOut?: number }) {
  const most = Math.max(...names.map(({ recentCount }) => recentCount));
  const foot = leftOut > 0 ? [`${leftOut} ${leftOut === 1 ? 'company has' : 'companies have'} no count from the newest read, so ${leftOut === 1 ? 'it is' : 'they are'} left out.`, ...COUNTED_ONCE] : COUNTED_ONCE;
  return (
    <ListCard title="Most talked about" sub={sub} foot={foot}>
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
                <Tag kind="plain">{`${formatNumber(recentCount, 0)} ${recentCount === 1 ? 'story' : 'stories'} in 7 days`}</Tag>
              </span>
            </div>
          }
        />
      ))}
    </ListCard>
  );
}
