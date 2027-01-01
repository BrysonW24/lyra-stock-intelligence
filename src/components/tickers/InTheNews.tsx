import { EmptyState, HeadlineRow, ListCard, Notice, PlainRow, SourceLine, TextAction } from '@/components/ScreenKit';
import type { Risk } from '@/components/ScreenKitCards';
import { SplitBar } from '@/components/ScreenKitCharts';
import { safeSourceUrl } from '@/components/SourceLink';
import { TryAgain } from '@/components/TryAgain';
import { storyHref } from '@/components/intelligence/story-words';
import { finished } from '@/components/tickers/how-it-is-doing';
import { CompanyOrEveryone, HappenedBefore, IfItRepeats, NotYet } from '@/components/tickers/InTheNewsBeside';
import { DidThePriceCare, HowItSpread, HowLoud, InTheNewsLoading, IsItFading, LABEL, NewsCard, numberedDays, OTHERS_APPEAR, WhoIsSayingIt, type PriceOver } from '@/components/tickers/InTheNewsCards';
import { InTheNewsActions } from '@/components/tickers/InTheNewsActions';
import { newsPageHref, type Pick } from '@/components/tickers/news-page-href';
import { nextResultsRow, readNextResults } from '@/components/tickers/next-results';
import { readDoing } from '@/components/tickers/read-doing';
import { newYorkTime } from '@/components/tickers/TickerNews';
import { tradingCurrency } from '@/lib/fx';
import { formatPercent } from '@/lib/format';
import type { CardAsk } from '@/lib/launcher-events';
import { dayWords, NEWS_IS_A_COUNT, storiesWords, WEEKS_FOR_USUAL } from '@/lib/news/against-usual';
import { readStories, readStoryTags } from '@/lib/news/read-story-days';
import { readUsualDays, type UsualRead } from '@/lib/news/read-usual-days';
import { outletWords, publisherUnknown } from '@/lib/news/outlet-name';
import { changeOn, changeOver, DAYS_KEPT, daysRead, fadeOf, LOUD_FROM, loudestDay, newYorkDay, outletsOf, outletsSoFar, nextDay, secondRise, storiesRead, storyDays } from '@/lib/news/story-days';
import { besidePeers, countsBySymbol, dayOfCounting, followed, isUnusual, isWhole, lastFullDay, readDays, risesOf, shownDays, usualBefore, usualProgress, withKept, YEAR_DAYS, type DayCounts, type Followed } from '@/lib/news/usual-days';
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

/** The companies Lyra puts in one group with this one, by the name its rows carry. */
export interface NewsGroup {
  name: string;
  symbols: readonly string[];
}

/** Why there is no usual yet, a line each: how far along the counting is, or that the read failed. */
function noUsualLines(symbol: string, saved: UsualRead, counting: number | null): string[] {
  if (saved.status === 'unread') return [`The saved daily counts for ${symbol} could not be read just now.`];
  return [`Lyra has no usual day for ${symbol} yet, so it cannot say if this is more than normal.`, usualProgress(counting)];
}

/**
 * One company in the news, from the stories Lyra keeps and the count it saves for each day. Everything is read when the
 * page is opened and nothing is stored. Until 12 weeks are saved there is no usual, so the pictures of a rise are drawn
 * when a day had enough stories to call one. With a usual they are drawn when a day passes 3 times it, and a month with
 * no such day has one picture.
 */
export async function InTheNews({ symbol, pick, mine, risks, ask, group = null, now = new Date() }: {
  symbol: string; pick: Pick; mine: Mine; risks: readonly Risk[]; ask: CardAsk | null; group?: NewsGroup | null; now?: Date;
}) {
  const counted = tradingCurrency(symbol) === 'USD';
  const [read, doing, stored, saved] = await Promise.all([
    counted ? readStoryTags(symbol) : null,
    readDoing(symbol).catch(() => null),
    counted ? readNextResults(symbol) : undefined,
    counted ? readUsualDays(symbol, group?.symbols ?? [], now) : ({ status: 'none' } as const),
  ]);
  const results = nextResultsRow(stored, null, now);
  const about = (past: readonly Followed[] = []) => <ForMe symbol={symbol} mine={mine} risks={risks} results={results} ask={ask} past={past} />;
  const forMe = about();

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
  const savedOwn: DayCounts = (saved.status === 'read' ? countsBySymbol(saved.own).get(symbol) : undefined) ?? new Map();
  const counts = withKept(savedOwn, days);
  // The chart: thirty days once they are saved, and only the days whose stories are kept until then.
  const shown = shownDays(days, savedOwn);
  const known = readDays(shown);
  const dates = shown.map((day) => day.day);
  const latest = lastFullDay(shown);
  const usual = latest ? usualBefore(latest.day, counts) : null;
  const rises = risesOf(shown, counts, usual);
  const unusual = new Set(shown.filter((day) => isUnusual(day.stories, usual)).map((day) => day.day));
  const loudest = loudestDay(known);

  // A rise to follow: with a usual, the days since it began; until then, a day with enough stories to call one.
  const rise = rises.now;
  const peak = rise ? loudestDay(known.filter((day) => day.day >= rise.first)) : loudest;
  const loud = usual === null ? (peak !== null && peak.stories >= LOUD_FROM ? peak : null) : rise ? peak : null;
  const second = loud ? secondRise(known, loud) : null;
  const first = stories.at(-1) ?? null;
  // The day it began. With no usual that is the first story of the page, unless days from before it are drawn too.
  const began = rise ? rise.first : shown.length === days.length ? first?.day ?? null : null;
  const numbers = loud ? numberedDays(shown, began ? { day: began } : null, loud, second) : new Map<string, number>();
  const outlets = outletsOf(stories);

  // A day or an outlet that is not on the page is no pick: the address may be an old one.
  const pickedDay = pick && 'day' in pick && days.some((day) => day.day === pick.day && day.stories > 0) ? pick.day : null;
  const pickedOutlet = pick && 'outlet' in pick && outlets.some((outlet) => outlet.name === pick.outlet) ? pick.outlet : null;
  const all = Boolean(pick && 'all' in pick);
  const open = Boolean(pickedDay || pickedOutlet || all);
  const asked = pickedDay ? stories.filter((story) => story.day === pickedDay) : pickedOutlet ? stories.filter((story) => story.source === pickedOutlet) : stories;
  const listed = asked.slice(0, open ? MOST : NEWEST);
  // A month with nothing unusual has one picture, and a day's stories when one is opened.
  const onePicture = usual !== null && !loud;
  const listing = stories.length > 0 && (!onePicture || open);
  const links = listing ? await readStories(symbol, listed) : null;

  const own = doing ? changeOver(dates, doing.own, rise?.first) : null;
  const price: PriceOver | 'unread' | null = !doing
    ? 'unread'
    : own && {
        own,
        indexName: doing.indexName,
        index: changeOver(dates, doing.market, rise?.first),
        from: rise?.first ?? null,
        onPicked: pickedDay ? { own: changeOn(pickedDay, doing.own), index: changeOn(pickedDay, doing.market) } : null,
      };
  const lastClose = doing ? finished(doing.own).dates.at(-1) : undefined;
  const old = now.getTime() - Date.parse(readAt) > OLD_AFTER_DAYS * DAY_MS;

  const past = rises.before.map((one) => followed(one, doing?.own ?? null));
  const whole = past.filter(isWhole);
  const lastFull = nextDay(names.at(-1)!, -1);
  const fullDates = dates.filter((day) => day <= lastFull);
  const beside = usual !== null && group && saved.status === 'read' ? besidePeers(symbol, counts, countsBySymbol(saved.group), fullDates, lastFull) : null;
  const firstSaved = [...savedOwn.keys()].sort()[0] ?? names[0]!;
  const noUsual = noUsualLines(symbol, saved, savedOwn.size === 0 ? null : dayOfCounting(latest?.day ?? lastFull, counts));
  // The first picture says why in full, and the two that need a usual only what is missing.
  const missing = { headline: saved.status === 'unread' ? 'Could not be read' : undefined, lines: noUsual.slice(-1) };
  const notes = [
    ...(usual === null ? noUsual : onePicture ? [OTHERS_APPEAR] : []),
    ...(shown.length > days.length ? [`Stories are kept for ${DAYS_KEPT} days, so an older day does not open.`] : []),
  ];

  return (
    <>
      {old ? <Notice kind="caution" headline={`Stories were last read on ${dayWords(readDay)}`} lines={['Nothing after that day is counted here.']} /> : null}
      <div className={TWO}>
        {/* The phone's order is the page's order; on a laptop the pictures pair up as drawn. */}
        <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-1"><HowLoud symbol={symbol} days={shown} peak={loudest} numbers={numbers} picked={pickedDay} usual={usual} latest={latest} notes={notes} /></div>
        {price && !onePicture ? <div className="min-w-0 lg:col-span-8 lg:col-start-1 lg:row-start-2"><DidThePriceCare symbol={symbol} days={dates} price={price} numbers={numbers} picked={pickedDay} unusual={unusual} /></div> : null}
        {/* Beside the first two: whether it is fading, or who is saying it on a week with no rise to follow. */}
        {outlets.length > 0 && !onePicture ? (
          <div className={`min-w-0 ${loud ? 'lg:col-span-5 lg:col-start-1 lg:row-start-3' : 'lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1'}`}><WhoIsSayingIt symbol={symbol} outlets={outlets} since={names[0]!} /></div>
        ) : null}
        {loud ? (
          <>
            {stories.length > 0 ? (
              <div className="min-w-0 lg:col-span-7 lg:col-start-6 lg:row-start-3">
                <HowItSpread
                  symbol={symbol} days={days} soFar={outletsSoFar(tags, names)} peak={loud} second={second} numbers={numbers}
                  first={first && first.day === began ? { outlet: first.source, day: first.day, when: newYorkTime(first.published_at) ?? dayWords(first.day) } : null}
                />
              </div>
            ) : null}
            <div className="min-w-0 lg:col-span-6 lg:col-start-1 lg:row-start-4">
              {beside && group ? <CompanyOrEveryone beside={beside} groupName={group.name} days={fullDates} to={lastFull} />
                : usual === null ? <NotYet title="This company, or everyone?" {...missing} />
                  : <NotYet title="This company, or everyone?" headline={group ? undefined : 'No peers to set beside it'} lines={[group ? `Its week and its peers' need ${WEEKS_FOR_USUAL + 1} whole weeks of counts.` : `Lyra has no group for ${symbol}.`]} />}
            </div>
            <div className="min-w-0 lg:col-span-6 lg:col-start-7 lg:row-start-4">
              {usual === null ? <NotYet title="Has this happened before?" {...missing} />
                : !doing ? <NotYet title="Has this happened before?" headline="Its prices could not be read" lines={['Its daily closes did not come back just now.']} />
                  : <HappenedBefore symbol={symbol} past={whole} left={past.length - whole.length} now={rise ? followed(rise, doing.own) : null} since={{ day: firstSaved, wholeYear: firstSaved <= nextDay(names.at(-1)!, -YEAR_DAYS) }} />}
            </div>
            <div className="min-w-0 lg:col-span-4 lg:col-start-9 lg:row-span-2 lg:row-start-1"><IsItFading peak={loud} fade={fadeOf(known, loud)} usual={usual} /></div>
          </>
        ) : null}
      </div>
      {listing || !onePicture ? (
        <div className={TWO}>
          {listing ? (
            <div id="stories" className="min-w-0 scroll-mt-[76px] lg:col-span-7">
              <Stories
                symbol={symbol} rows={links ?? listed.map((tag) => ({ tag, story: null }))} linksRead={links !== null} total={stories.length} asked={asked.length} counted={pickedDay ? days.find((day) => day.day === pickedDay)!.stories : asked.length}
                named={pickedDay ? dayWords(pickedDay) : pickedOutlet} open={open} alone={onePicture}
              />
            </div>
          ) : null}
          {onePicture ? null : <div className="min-w-0 lg:col-span-5">{about(loud ? whole : [])}</div>}
        </div>
      ) : null}
      <SourceLine lines={[
        { text: `Stories: Finnhub, to ${newYorkTime(readAt)} New York` },
        ...(lastClose && !onePicture ? [{ text: `Prices: Yahoo Finance, close ${dayWords(lastClose)}` }] : []),
        { text: NEWS_IS_A_COUNT },
      ]} />
    </>
  );
}

/** 9. What are they saying? Headline, outlet, time and link, never the story's own text. */
function Stories({ symbol, rows, linksRead, total, asked, counted, named, open, alone }: {
  symbol: string;
  rows: NonNullable<Awaited<ReturnType<typeof readStories>>>;
  linksRead: boolean;
  /** Every story counted on the page, and how many the pick asks for. */
  total: number;
  asked: number;
  /** A day's bar counts one headline from several outlets once, and this list shows each. */
  counted: number;
  /** The day or the outlet picked, in words. */
  named: string | null;
  open: boolean;
  /** The page has no list until a day is opened, so there is nothing to go back to but the page. */
  alone: boolean;
}) {
  return (
    <ListCard
      title="What are they saying?"
      sub={named ? `${named}: ${storiesWords(counted)}${counted < asked ? `, ${asked} with other outlets' copies` : ''}, newest first` : 'Newest first, times in New York'}
      foot={[...(rows.length < asked && open ? [`The newest ${rows.length} of ${asked}.`] : []), ...(linksRead ? [] : ['The links did not load, so these do not open just now.'])]}
    >
      {rows.map(({ tag, story }) => {
        const outlet = safeSourceUrl(story?.sourceUrl);
        const source = outletWords(story ?? { sourceName: tag.source, publisherUnknown: publisherUnknown(tag.source) });
        const meta = [source, newYorkTime(tag.published_at), !outlet && linksRead && 'Source link unavailable'].filter(Boolean).join(' · ');
        return <HeadlineRow key={JSON.stringify([tag.headline, tag.source, tag.published_at])} title={tag.headline} meta={meta} metaWraps href={outlet ?? (story ? storyHref(story.id, symbol, false, true) : undefined)} external={outlet !== null} />;
      })}
      {open ? (
        <li className="flex min-h-[52px] items-center"><TextAction label={alone ? 'Close these stories' : `Back to the newest ${NEWEST}`} href={alone ? newsPageHref(symbol) : `${newsPageHref(symbol)}#stories`} /></li>
      ) : total > rows.length ? (
        <PlainRow tall name={`All ${storiesWords(total)}`} href={newsPageHref(symbol, { all: true })} chevron />
      ) : null}
    </ListCard>
  );
}

/** 10. What does it mean for me? What is held of it, what could go wrong, and two next steps. Figures only, never what to do. */
function ForMe({ symbol, mine, risks, results, ask, past }: { symbol: string; mine: Mine; risks: readonly Risk[]; results: ReturnType<typeof nextResultsRow>; ask: CardAsk | null; past: readonly Followed[] }) {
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
      {share && past.length > 0 ? <IfItRepeats share={share.pct} past={past} whole={whole} /> : null}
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
