import { Fragment } from 'react';
import { DisputedReports, HeadlineLinks } from '@/components/market-story/HeadlineLinks';
import { DataMark } from '@/components/phone/DataLabel';
import { CardLoadFailure } from '@/components/CardErrorBoundary';
import { HeadlineRow, ListCard, PlainRow } from '@/components/ScreenKit';
import { safeSourceUrl } from '@/components/SourceLink';
import { storyHref } from '@/components/intelligence/story-words';
import { newsCountsOn, newsPageHref } from '@/components/tickers/news-page-href';
import type { TickerIntelProps } from '@/components/tickers/TickerInsightsPanel';
import { reportInstant } from '@/lib/market-story/distinct-reports';
import { tradingCurrency } from '@/lib/fx';
import { companyStoriesOnce } from '@/lib/news/one-story-once';
import { outletWords } from '@/lib/news/outlet-name';

/** At most this many stories for the name, newest first, as the render draws. Older ones are on the news page. */
const MOST = 3;
const TITLE = 'In the news';

const NEW_YORK = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true });

/**
 * When a story came out, on New York's clock, as the render writes it: "23 Dec, 2:20pm". Put together from the
 * parts, so the words do not change with the machine's own date style. Null for a time that cannot be read.
 */
export function newYorkTime(iso: string): string | null {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const part = Object.fromEntries(NEW_YORK.formatToParts(at).map(({ type, value }) => [type, value]));
  return `${part.day} ${part.month}, ${part.hour}:${part.minute}${(part.dayPeriod ?? '').toLowerCase()}`;
}

/**
 * In the news on the stock page, as mockups/ticker-v3.html draws it (frame 1e): the three newest stories tagged
 * for the name, each with its outlet and when it came out in New York, in words as other pages use the reader's own clock, each opening at the outlet. A headline several
 * outlets ran is one row, with the others one tap down. Only a real
 * web address is ever linked: a story stored with none, or with something that is not one, opens Lyra's own
 * story page instead. A company whose news was read and has no story it is sure of
 * says that, with the days read (a name that is also a word, such as Snap, is missed in some headlines); the card is not
 * drawn for a name whose news was never read, or when there is no live feed; when the read failed it says so in one line with Try again. When a later read did not take
 * all of the company's news, it says when the last whole read was. Sample stories
 * show only on the demo tour, each one marked; a live page never borrows them. The count of stories ("14 stories
 * today, usually 3") is not drawn: nothing keeps a usual yet. The last row opens the page that counts them by day,
 * where that page is switched on.
 */
export function TickerNews({ signal, news, newsSource, newsReadAt, newsBehind, newsIncomplete, pageMode }: TickerIntelProps) {
  if (newsSource === 'unavailable' || (newsIncomplete && !news.some(item => item.tickers.includes(signal.symbol)))) {
    return (
      <div data-testid="ticker-news">
        <ListCard title={TITLE}>
          <li className="py-[12px]">
            <CardLoadFailure message="News did not load." />
          </li>
        </ListCard>
      </div>
    );
  }
  const sample = newsSource === 'sample';
  if (sample && pageMode !== 'demo') return null;
  const tagged = news
    .filter((item) => item.tickers.includes(signal.symbol))
    .sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  const read = newsReadAt && !sample ? newYorkTime(newsReadAt) : null;
  const behind = newsBehind && read ? (
    <li className="border-b border-line py-[12px] text-sub text-ink-2 last:border-b-0">
      Lyra last read all of {signal.symbol}&rsquo;s news on {read}, New York time, so newer stories may be missing.
    </li>
  ) : null;
  // A lone story needs no ordering or correction comparison. Keep its outlet even without a reliable time.
  const undatedOnly = tagged.length === 1 && !Number.isFinite(reportInstant(tagged[0]!.publishedAt));
  const { groups, disputed }: ReturnType<typeof companyStoriesOnce> = sample || undatedOnly
    ? { groups: tagged.slice(0, MOST).map((primary) => ({ primary, headlineLinks: [] })), disputed: [] }
    : companyStoriesOnce(signal.symbol, tagged, MOST);
  if (groups.length === 0 && disputed.length === 0) {
    if (!read) return null;
    return (
      <div data-testid="ticker-news">
        <ListCard title={TITLE}>
          <li className="border-b border-line py-[12px] text-sub text-ink-2 last:border-b-0">
            Lyra found no story it could be sure is about {signal.symbol} in the 7 days to {read}, New York time.
          </li>
          {behind}
        </ListCard>
      </div>
    );
  }
  return (
    <div data-testid="ticker-news">
      <ListCard title={TITLE}>
        {groups.map(({ primary: story, headlineLinks }) => {
          const outlet = safeSourceUrl(story.sourceUrl);
          const when = Number.isFinite(reportInstant(story.publishedAt)) ? newYorkTime(story.publishedAt) : null;
          return (
            <Fragment key={story.id}>
              <HeadlineRow
                title={story.headline}
                meta={
                  <>
                    {outletWords(story)}
                    {when ? (
                      <>
                        {' · '}
                        <time dateTime={story.publishedAt}>{when} New York time</time>
                      </>
                    ) : ' · Publication time unavailable'}
                    {sample ? (
                      <>
                        {' '}
                        <DataMark kind="sample" />
                      </>
                    ) : null}
                  </>
                }
                href={outlet ?? storyHref(story.id, signal.symbol, false, true)}
                external={outlet !== null}
              />
              {headlineLinks.length > 0 ? <li className="border-b border-line last:border-b-0"><HeadlineLinks links={headlineLinks} zone="America/New_York" zoneWords="New York time" /></li> : null}
            </Fragment>
          );
        })}
        {disputed.length > 0 ? <li className="border-b border-line py-[12px] last:border-b-0"><DisputedReports reports={disputed} zone="America/New_York" zoneWords="New York time" /></li> : null}
        {newsIncomplete ? <li className="border-b border-line py-[12px] text-sub text-ink-2">Some story links could not be loaded.</li> : null}
        {behind}
        {/* Only US companies' stories are counted by day. */}
        {newsCountsOn() && !sample && tradingCurrency(signal.symbol) === 'USD' ? <PlainRow tall name="How loud it is, day by day" href={newsPageHref(signal.symbol)} chevron /> : null}
      </ListCard>
    </div>
  );
}
