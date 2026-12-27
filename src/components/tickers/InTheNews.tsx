import { EmptyState, HeadlineRow, ListCard, Notice, PlainRow, SourceLine, TextAction } from '@/components/ScreenKit';
import type { Risk } from '@/components/ScreenKitCards';
import { SplitBar } from '@/components/ScreenKitCharts';
import { safeSourceUrl } from '@/components/SourceLink';
import { TryAgain } from '@/components/TryAgain';
import { storyHref } from '@/components/intelligence/story-words';
import { finished } from '@/components/tickers/how-it-is-doing';
import { DidThePriceCare, HowItSpread, HowLoud, InTheNewsLoading, IsItFading, NewsCard, numberedDays, WhoIsSayingIt, type PriceOver } from '@/components/tickers/InTheNewsCards';
import { InTheNewsActions } from '@/components/tickers/InTheNewsActions';
import { newsPageHref, type Pick } from '@/components/tickers/news-page-href';
import { nextResultsRow, readNextResults } from '@/components/tickers/next-results';
import { readDoing } from '@/components/tickers/read-doing';
import { newYorkTime } from '@/components/tickers/TickerNews';
import { tradingCurrency } from '@/lib/fx';
import { formatPercent } from '@/lib/format';
import type { CardAsk } from '@/lib/launcher-events';
import { dayWords, NEWS_IS_A_COUNT, storiesWords } from '@/lib/news/against-usual';
import { readStories, readStoryTags } from '@/lib/news/read-story-days';
import { changeOn, changeOver, DAYS_KEPT, daysRead, fadeOf, LOUD_FROM, loudestDay, newYorkDay, outletsOf, outletsSoFar, secondRise, storiesRead, storyDays, type StoryTag } from '@/lib/news/story-days';
import type { ListedWeight } from '@/lib/portfolio-totals';

export { InTheNewsLoading };

/** The newest stories shown first, and the most one list holds. */
const NEWEST = 5;
const MOST = 100;
/** A read older than this many days is said at the top: no old count is shown as new. */
const OLD_AFTER_DAYS = 2;
const DAY_MS = 86_400_000;

/** What the reader holds of it: a share, held with a share Lyra cannot work out, not held, or not something this page can know. */
export type Mine = ListedWeight | 'unknown' | 'none' | 'unread' | null;

const TWO = 'grid gap-[12px] lg:grid-cols-12 lg:items-start lg:gap-x-[16px]';

/**
 * One company in the news, from the stories Lyra keeps. Everything is read when the page is opened and nothing is
 * stored. The pictures of a rise are drawn only when a day had enough stories to call one.
 */
export async function InTheNews({ symbol, pick, mine, risks, ask, now = new Date() }: { symbol: string; pick: Pick; mine: Mine; risks: readonly Risk[]; ask: CardAsk | null; now?: Date }) {
  const counted = tradingCurrency(symbol) === 'USD';
  const [read, doing, stored] = await Promise.all([
    counted ? readStoryTags(symbol) : null,
    readDoing(symbol).catch(() => null),
    counted ? readNextResults(symbol) : undefined,
  ]);
  const results = nextResultsRow(stored, null, now);
  const forMe = <ForMe symbol={symbol} mine={mine} risks={risks} results={results} ask={ask} />;

  if (!counted || !read || read.status === 'never') {
    return (
      <div className={TWO}>
        <div className="lg:col-span-8">
          <NewsCard title="How loud is it?">
            <Notice
              headline={counted ? `Lyra has not read any news about ${symbol} yet` : `Lyra does not count stories about ${symbol}`}
              lines={counted ? undefined : ['Its news source covers US companies only.']}
            />
          </NewsCard>
        </div>
        <div className="lg:col-span-4">{forMe}</div>
        <div className="lg:col-span-12"><SourceLine /></div>
      </div>
    );
  }
  if (read.status === 'unavailable') {
    return (
      <div className={TWO}>
        <div className="lg:col-span-8">
          <NewsCard title="How loud is it?">
            <Notice kind="caution" headline="Stories could not be read" lines={['No old count is shown as new.']} />
            <TryAgain />
          </NewsCard>
        </div>
        <div className="lg:col-span-4">{forMe}</div>
        <div className="lg:col-span-12"><SourceLine /></div>
      </div>
    );
  }

  const { tags, readAt } = read;
  const readDay = newYorkDay(readAt)!;
  const names = daysRead(readAt, now);
  // Only the read's own day is left, which was not over, or nothing is.
  if (names.length < 2) {
    return (
      <div className={TWO}>
        <div className="lg:col-span-8">
          <NewsCard title="How loud is it?">
            <Notice kind="caution" headline={`Stories were last read on ${dayWords(readDay)}`} lines={[`Lyra keeps a story for ${DAYS_KEPT} days, so too few are left to count.`]} />
          </NewsCard>
        </div>
        <div className="lg:col-span-4">{forMe}</div>
        <div className="lg:col-span-12"><SourceLine /></div>
      </div>
    );
  }
  const stories = storiesRead(tags, names);
  const days = storyDays(tags, names);
  const peak = loudestDay(days);
  const loud = peak !== null && peak.stories >= LOUD_FROM ? peak : null;
  const second = loud ? secondRise(days, loud) : null;
  const first = stories.at(-1) ?? null;
  const firstDay = first ? days.find((day) => day.day === first.day) ?? null : null;
  const numbers = loud ? numberedDays(days, firstDay, loud, second) : new Map<string, number>();
  const outlets = outletsOf(stories);

  // A day or an outlet that is not on the page is no pick: the address may be an old one.
  const pickedDay = pick && 'day' in pick && days.some((day) => day.day === pick.day && day.stories > 0) ? pick.day : null;
  const pickedOutlet = pick && 'outlet' in pick && outlets.some((outlet) => outlet.name === pick.outlet) ? pick.outlet : null;
  const all = Boolean(pick && 'all' in pick);
  const asked = pickedDay ? stories.filter((story) => story.day === pickedDay) : pickedOutlet ? stories.filter((story) => story.source === pickedOutlet) : stories;
  const listed = asked.slice(0, pickedDay || pickedOutlet || all ? MOST : NEWEST);
  const links = await readStories(symbol, listed);

  const own = doing ? changeOver(names, doing.own) : null;
  const price: PriceOver | 'unread' | null = !doing
    ? 'unread'
    : own && {
        own,
        indexName: doing.indexName,
        index: changeOver(names, doing.market),
        onPicked: pickedDay ? { own: changeOn(pickedDay, doing.own), index: changeOn(pickedDay, doing.market) } : null,
      };
  const lastClose = doing ? finished(doing.own).dates.at(-1) : undefined;
  const old = now.getTime() - Date.parse(readAt) > OLD_AFTER_DAYS * DAY_MS;

  return (
    <>
      {old ? <Notice kind="caution" headline={`Stories were last read on ${dayWords(readDay)}`} lines={['Nothing after that day is counted here.']} /> : null}
      <div className={TWO}>
        {/* The phone's order is the page's order; on a laptop the pictures pair up as drawn. */}
        <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-1"><HowLoud symbol={symbol} days={days} peak={peak} numbers={numbers} picked={pickedDay} /></div>
        {price ? <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-2"><DidThePriceCare symbol={symbol} days={names} price={price} numbers={numbers} picked={pickedDay} /></div> : null}
        {/* Beside the first two: whether it is fading, or who is saying it on a week with no rise to follow. */}
        {outlets.length > 0 ? (
          <div className={`min-w-0 ${loud ? 'lg:col-span-5 lg:col-start-1 lg:row-start-3' : 'lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1'}`}><WhoIsSayingIt symbol={symbol} outlets={outlets} /></div>
        ) : null}
        {loud ? (
          <>
            <div className="min-w-0 lg:col-span-7 lg:col-start-6 lg:row-start-3">
              <HowItSpread
                symbol={symbol} days={days} soFar={outletsSoFar(tags, names)} peak={loud} second={second} numbers={numbers}
                first={first && { outlet: first.source, day: first.day, when: newYorkTime(first.published_at) ?? dayWords(first.day) }}
              />
            </div>
            <div className="min-w-0 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1"><IsItFading peak={loud} fade={fadeOf(days, loud)} /></div>
          </>
        ) : null}
      </div>
      <div className={TWO}>
        {stories.length > 0 ? (
          <div id="stories" className="min-w-0 scroll-mt-[76px] lg:col-span-7">
            <Stories
              symbol={symbol} rows={links ?? listed.map((tag) => ({ tag, story: null }))} linksRead={links !== null} total={stories.length} asked={asked.length}
              named={pickedDay ? dayWords(pickedDay) : pickedOutlet} open={Boolean(pickedDay || pickedOutlet || all)}
            />
          </div>
        ) : null}
        <div className="min-w-0 lg:col-span-5">{forMe}</div>
      </div>
      <SourceLine lines={[
        { text: `Stories: Finnhub, to ${newYorkTime(readAt)} New York` },
        ...(lastClose ? [{ text: `Prices: Yahoo Finance, close ${dayWords(lastClose)}` }] : []),
        { text: NEWS_IS_A_COUNT },
      ]} />
    </>
  );
}

/** 9. What are they saying? Headline, outlet, time and link, never the story's own text. */
function Stories({ symbol, rows, linksRead, total, asked, named, open }: {
  symbol: string;
  rows: NonNullable<Awaited<ReturnType<typeof readStories>>>;
  linksRead: boolean;
  /** Every story counted on the page, and how many the pick asks for. */
  total: number;
  asked: number;
  /** The day or the outlet picked, in words. */
  named: string | null;
  open: boolean;
}) {
  const line = (tag: StoryTag) => [tag.source, newYorkTime(tag.published_at)].filter(Boolean).join(' · ');
  return (
    <ListCard
      title="What are they saying?"
      sub={named ? `${named}: ${storiesWords(asked)}, newest first` : 'Newest first, times in New York'}
      foot={[...(rows.length < asked && open ? [`The newest ${rows.length} of ${asked}.`] : []), ...(linksRead ? [] : ['The links did not load, so these do not open just now.'])]}
    >
      {rows.map(({ tag, story }) => {
        const outlet = safeSourceUrl(story?.sourceUrl);
        return <HeadlineRow key={`${tag.headline}|${tag.source}`} title={tag.headline} meta={line(tag)} metaWraps href={outlet ?? (story ? storyHref(story.id, symbol, false, true) : undefined)} external={outlet !== null} />;
      })}
      {open ? (
        <li className="flex min-h-[52px] items-center"><TextAction label={`Back to the newest ${NEWEST}`} href={`${newsPageHref(symbol)}#stories`} /></li>
      ) : total > rows.length ? (
        <PlainRow tall name={`All ${storiesWords(total)}`} href={newsPageHref(symbol, { all: true })} chevron />
      ) : null}
    </ListCard>
  );
}

const LABEL = 'text-xs font-semibold uppercase tracking-[0.08em] text-ink-3';

/** 10. What does it mean for me? What is held of it, what could go wrong, and two next steps. Figures only, never what to do. */
function ForMe({ symbol, mine, risks, results, ask }: { symbol: string; mine: Mine; risks: readonly Risk[]; results: ReturnType<typeof nextResultsRow>; ask: CardAsk | null }) {
  const share = mine && typeof mine === 'object' ? mine : null;
  const whole = share?.of ? `your ${share.of} holdings` : 'your portfolio';
  const size = share ? formatPercent(share.pct) : null;
  const answer = size
    ? <><b className="font-semibold text-ink">{size}</b>{` of ${whole}`}</>
    : mine === 'none' ? `You do not hold ${symbol}.`
      : mine === 'unknown' ? `You hold ${symbol}, but its share of your portfolio cannot be worked out just now.`
        : mine === 'unread' ? 'Your holdings could not be read just now.' : undefined;
  return (
    <NewsCard title="What does it mean for me?" answer={answer}>
      {share ? <SplitBar size="medium" label={`${symbol} is ${size} of ${whole}`} parts={[{ name: symbol, share: share.pct, tone: 0 }, { name: 'Everything else', share: 100 - share.pct, tone: 'off' }]} /> : null}
      <p className={LABEL}>What could go wrong</p>
      <ul>
        {risks.map((risk) => <HeadlineRow key={risk.fact} title={risk.fact} meta={risk.from} metaWraps whole />)}
        {results ? <PlainRow tall name="Next results" value={results.value} second={results.second} /> : null}
      </ul>
      {results?.source ? <p className="text-small leading-[1.4] text-ink-3">{results.source}</p> : null}
      <InTheNewsActions symbol={symbol} ask={ask} />
    </NewsCard>
  );
}

/** A copy with no database, or an example: its stories are samples, so there is nothing real to count. */
export function NoStoriesKept() {
  return <div className="terminal-panel rounded-panel"><EmptyState line="No stories to count" second="This page counts real stories Lyra has kept, and the examples have none." /></div>;
}
