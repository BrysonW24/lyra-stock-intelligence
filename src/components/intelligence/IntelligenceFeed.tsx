'use client';

import { Fragment, useMemo } from 'react';
import { useSearchParams } from 'next/navigation';
import { Action, ListCard, Notice, SourceLine } from '@/components/ScreenKit';
import { Chips } from '@/components/ScreenKitForms';
import { DisputedReports, HeadlineLinks } from '@/components/market-story/HeadlineLinks';
import { useBookSymbols } from '@/components/briefing/useDeviceSymbols';
import { StoryRow } from '@/components/intelligence/StoryRow';
import { TalkedAbout } from '@/components/intelligence/TalkedAbout';
import type { NamePrice, StoryMoves } from '@/components/intelligence/story-moves';
import { dayName, mostTalked, oneName, readWords, shortDay, storyHref } from '@/components/intelligence/story-words';
import { atLeast, oneOf, useKeptChoice } from '@/components/use-kept-choice';
import type { BriefingBook } from '@/lib/updates/book';
import type { IntelligenceItem, TickerHype } from '@/lib/intelligence';
import { sortIntelligenceFeed } from '@/lib/intelligence';
import { companyStoriesOnce, storiesOnce } from '@/lib/news/one-story-once';
import { newWords, useNewSince } from '@/lib/news/use-new-since';
import { useRelativeTime } from '@/lib/use-relative-time';
import { DEFAULT_DAY_ZONE, localDayIso } from '@/lib/local-day';

interface IntelligenceFeedProps {
  book?: BriefingBook;
  feed: IntelligenceItem[];
  hypeMap: Record<string, TickerHype>;
  /** 'live' = worker rows; 'sample' = bundled illustrative feed. Drives the honesty notice. */
  source?: 'live' | 'sample';
  updatedAt?: string | null;
  /** The reader's saved zone, read on the server; Sydney when none. */
  zone?: string | null;
  /** Each name's company, from the listed names. */
  names?: Record<string, string>;
  /** The price and the day's move of each name the page prints one for, where the scan holds it. */
  prices?: Record<string, NamePrice>;
  /** Whose those prices are ("Prices: Yahoo Finance"), or null when there are none to credit. */
  priceFrom?: string | null;
  /** How each story's names moved, by story id; null where no move was read. */
  moves?: Record<string, StoryMoves | null>;
  /** Scanned names whose only story count is from an earlier read, so they are not ranked. */
  leftOut?: number;
  /** How many stories the read stops at, when it reached that many: older ones are stored and not in `feed`. */
  newestOnly?: number;
}

const STORIES_PER_PAGE = 20;
const STALE_AFTER_MS = 24 * 3_600_000;
const NO_PRICES: Record<string, NamePrice> = {};
const NO_MOVES: Record<string, StoryMoves | null> = {};

type Scope = 'all' | 'mine' | 'talked' | 'name';
/** What Back reads back: a tab the reader can choose, and a count of stories no smaller than the page opens with. */
const keptTab = oneOf(['all', 'mine', 'talked'] as const);
const keptShown = atLeast(STORIES_PER_PAGE);

/**
 * The news feed, as explore-intelligence-v3.html draws it: who is talked about most, each with its price and a bar for
 * how many stories name it, then the stories by day, each with how its names moved. On a laptop the stories sit beside
 * the names. A story opens on its own page; a name (?name=, from a row) shows only its stories, with its own chip, and
 * a story opened from there keeps the name for its back arrow. A headline several outlets ran is one row, with the others
 * one tap down, and is counted once.
 */
export function IntelligenceFeed({ book, feed, hypeMap, source = 'sample', updatedAt = null, zone, names = {}, prices = NO_PRICES, priceFrom = null, moves = NO_MOVES, leftOut = 0, newestOnly }: IntelligenceFeedProps) {
  const name = oneName(useSearchParams()?.get('name'));
  const ago = useRelativeTime();
  const symbols = useBookSymbols(book);
  const tz = zone ?? DEFAULT_DAY_ZONE;
  // The tab, and how far "Show older" went, are there again on Back from a story.
  const [tab, setTab] = useKeptChoice<Exclude<Scope, 'name'>>('intelligence.tab', 'all', keptTab);
  const canPersonalise = source === 'live' && symbols.length > 0;
  const scope: Scope = name ? 'name' : tab === 'mine' && !canPersonalise ? 'all' : tab;
  // A long read opens on the newest stories; the rest is one tap away, so the page is not a mile long.
  const [shown, setShown] = useKeptChoice('intelligence.shown', STORIES_PER_PAGE, keptShown);

  const talked = useMemo(() => mostTalked(hypeMap), [hypeMap]);

  // The samples are drawn as they are: none is a copy of another.
  const live = source === 'live';
  const newSince = useNewSince('intelligence', live ? updatedAt : null);
  const inRead = useMemo(() => (live ? storiesOnce(feed).groups.length : feed.length), [feed, live]);
  const { stories, elsewhere, disputed } = useMemo(() => {
    const picked =
      scope === 'name' && name ? feed.filter((item) => item.tickers.includes(name))
        : scope === 'mine' ? feed.filter((item) => item.tickers.some((t) => symbols.includes(t)))
          : feed;
    const once: ReturnType<typeof storiesOnce> = !live ? { groups: picked.map((primary) => ({ primary, headlineLinks: [] })), disputed: [] }
      : scope === 'name' && name ? companyStoriesOnce(name, picked, Infinity) : storiesOnce(picked);
    // Newest day first (in the reader's zone) so day headings run in order and today is never behind Show older;
    // relevance only breaks ties within a day.
    const ordered = sortIntelligenceFeed(once.groups.map(({ primary }) => primary)).sort((a, b) =>
      localDayIso(new Date(b.publishedAt), tz).localeCompare(localDayIso(new Date(a.publishedAt), tz)));
    return { stories: ordered, elsewhere: new Map(once.groups.map(({ primary, headlineLinks }) => [primary, headlineLinks])), disputed: once.disputed };
  }, [feed, live, scope, name, symbols, tz]);

  const choose = (value: Scope) => {
    if (value === 'name') return;
    setTab(value);
    setShown(STORIES_PER_PAGE);
    // The name came in the address, so another choice goes back to the whole feed; Back returns to the name.
    if (name) window.history.pushState(null, '', '/intelligence');
  };

  const fresh = newWords(stories.filter((item) => newSince(item.sourceReadAt)).length);
  const stale = source === 'live' && updatedAt !== null && Date.now() - Date.parse(updatedAt) > STALE_AFTER_MS;
  const hypeNames = scope === 'talked' ? talked : talked.slice(0, 3);
  const days = new Map<string, IntelligenceItem[]>();
  for (const item of stories.slice(0, shown)) {
    const key = localDayIso(new Date(item.publishedAt), tz);
    days.set(key, [...(days.get(key) ?? []), item]);
  }
  const read = source === 'live' && updatedAt ? readWords(updatedAt, tz) : '';
  const talkedShown = scope !== 'mine' && hypeNames.length > 0;
  // Credited only while one is on the screen: beside a name talked about, or as the move of a story about one name.
  const priceShown = (talkedShown && hypeNames.some(({ ticker }) => prices[ticker]))
    || (scope !== 'talked' && stories.slice(0, shown).some(({ id, tickers }) => tickers.length === 1 && moves[id] && prices[tickers[0]!]));
  const from = source !== 'live' ? 'Sample headlines' : [`News: Finnhub${read && !talkedShown ? `, read ${read}` : ''}`, priceShown ? priceFrom : null].filter(Boolean).join(' · ');
  // With both lists on the page a laptop has them side by side. One alone keeps the first column, so the chips never move.
  const columns = scope === 'mine' || scope === 'talked' ? 'space-y-[12px] xl:w-[calc(50%-8px)]' : 'space-y-[12px] xl:grid xl:grid-cols-2 xl:items-start xl:gap-[16px] xl:space-y-0';

  return (
    <div className="space-y-[12px]">
      {source === 'sample' ? (
        <Notice kind="caution" headline="Sample headlines." lines={['Not real news.', 'Illustrative examples, shown only because no live feed is set up here.']} />
      ) : stale ? (
        <Notice kind="caution" headline={`News as of ${ago(updatedAt)}.`} lines={[`Last read ${shortDay(localDayIso(new Date(updatedAt!), tz))}.`]} />
      ) : null}

      <div className={columns}>
        <div className="min-w-0 space-y-[12px]">
          <Chips<Scope> label="Stories" value={scope} onChange={choose} options={[
            { value: 'all', label: 'All' },
            ...(canPersonalise ? [{ value: 'mine' as const, label: 'Yours' }] : []),
            { value: 'talked', label: 'Most talked about' },
            ...(name ? [{ value: 'name' as const, label: name }] : []),
          ]} />
          {talkedShown ? (
            <TalkedAbout names={hypeNames} companies={names} prices={prices} leftOut={leftOut} sample={!live}
              sub={live ? `${inRead} ${inRead === 1 ? 'story' : 'stories'} in this read${read ? ` · read ${read}` : ''}` : `${inRead} sample ${inRead === 1 ? 'story' : 'stories'}`} />
          ) : scope !== 'mine' ? (
            <p className="text-sub text-ink-2">Story counts have not been computed yet, so nothing is shown rather than sample values.</p>
          ) : null}
        </div>

        {scope !== 'talked' ? (
          <div className="min-w-0 space-y-[12px]">
            {fresh ? <p className="text-xs text-ink-3">{fresh}</p> : null}
            {stories.length === 0 && disputed.length === 0 ? (
              <Notice headline={scope === 'mine' ? 'No stories on your names in this read.' : name ? `No stories on ${name} in this read.` : 'No stories in this read.'} />
            ) : (
              Array.from(days, ([day, items]) => (
                <ListCard key={day} title={dayName(day)} label={`Stories from ${dayName(day)}`}>
                  {items.map((item) => (
                    <Fragment key={item.id}>
                      <StoryRow item={item} href={storyHref(item.id, name)} moves={moves[item.id]} prices={prices} fresh={newSince(item.sourceReadAt)} />
                      {elsewhere.get(item)?.length ? <li className="border-b border-line last:border-b-0"><HeadlineLinks links={elsewhere.get(item)} zone={tz} /></li> : null}
                    </Fragment>
                  ))}
                </ListCard>
              ))
            )}
            {stories.length > shown ? <Action quiet wide onClick={() => setShown((n) => n + STORIES_PER_PAGE)}>Show older</Action> : null}
            {newestOnly ? <p className="text-xs text-ink-3">{`News comes from the newest ${newestOnly} stored stories: open a company for its own latest.`}</p> : null}
            <DisputedReports reports={disputed} zone={tz} />
          </div>
        ) : null}
      </div>
      <SourceLine source={`${from} · Most talked about counts news, not quality`} />
    </div>
  );
}
