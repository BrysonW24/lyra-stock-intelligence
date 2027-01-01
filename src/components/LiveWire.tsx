'use client';

import { useState, type ReactNode } from 'react';
import { useBookSymbols, useDeviceBook } from '@/components/briefing/useDeviceSymbols';
import { CalendarEventDrawer } from '@/components/calendar/CalendarEventDrawer';
import type { CalendarNames } from '@/components/calendar/words';
import { DisputedReports } from '@/components/market-story/HeadlineLinks';
import { DetailDrawer } from '@/components/DetailDrawer';
import { LocalTime } from '@/components/LocalTime';
import { DataMark } from '@/components/phone/DataLabel';
import { Beside, OPENED_COLUMN, useBeside, useCursorBeside } from '@/components/radar/Beside';
import { Action, HeadlineFigure, HeadlineRow, ListCard, Notice, PlainRow, SourceLine } from '@/components/ScreenKit';
import { Chips, PageHeader, Segmented } from '@/components/ScreenKitForms';
import { safeSourceUrl } from '@/components/SourceLink';
import { ScoreLabel } from '@/components/track-record/ScoreLabel';
import { TryAgain } from '@/components/TryAgain';
import { atLeast, oneOf, someNames, useKeptChoice } from '@/components/use-kept-choice';
import { ScoreLine } from '@/components/wire/ScoreLine';
import { TodayCard } from '@/components/wire/TodayCard';
import { WireRow, opensHere, type WirePrice } from '@/components/wire/WireRow';
import { atWords, beforeWords, byDay, clockIn, dayHeading, isAbout, sameDayAs, sourceWords } from '@/components/wire/words';
import type { MarketDays } from '@/lib/calendar';
import type { FeedItem, FeedKind } from '@/lib/feed';
import type { DisputedReport } from '@/lib/market-story/distinct-reports';
import { newWords, useNewSince } from '@/lib/news/use-new-since';
import { STATUS_WORD } from '@/lib/score-words';
import type { BriefingBook } from '@/lib/updates/book';
import type { SignalRow } from '@/types/scanner';

/** Days on the page before "Show older", as explore-wire-v3.html draws them, and rows of one day before "Show 6 more". */
const DAYS = 2;
const DAY_ROWS = 3;
/** Rows at a time where no day is known. */
const PAGE = 30;
/** The page is given the largest score changes and no more than this many (deriveSignalChanges in lib/data.ts). */
const MOST_SIGNALS = 6;

const FILTERS: Array<{ value: 'all' | FeedKind; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'signal', label: 'Signals' },
  { value: 'news', label: 'News' },
  { value: 'event', label: 'Events' },
];
/** What Back reads back for this page: a filter and a scope it offers, and counts no smaller than it opens with. */
const keptFilter = oneOf(FILTERS.map(({ value }) => value));
const keptScope = oneOf(['all', 'mine'] as const);
const keptDays = atLeast(DAYS);
const keptLimit = atLeast(PAGE);

/** What each kind of row is read from, as the incomplete-list line names it, and what its own tab says when that read failed. */
const PART: Record<FeedKind, { name: string; failed: string; why: string; rest: string }> = {
  signal: { name: 'signal changes', failed: 'Signal changes unavailable', why: 'Lyra could not read the signal changes.', rest: 'News and events are still shown under All.' },
  news: { name: 'the news', failed: 'News unavailable', why: 'Lyra could not read the headlines.', rest: 'Signals and events are still shown under All.' },
  event: { name: 'the calendar', failed: 'Events unavailable', why: 'Lyra could not read the calendar.', rest: 'Signals and news are still shown under All.' },
};

const DIRECTION: Record<NonNullable<FeedItem['status']>, string> = { improving: 'Improving', weakening: 'Weakening', neutral: 'No clear direction' };

/**
 * A signal change opened (explore-wire-v3.html, frame 1b): the status and the score it moved to, the score at each close
 * up to then, the price and what moved, the headlines of the same day, and the way to the ticker. The line is drawn for a
 * score that belongs to a close; one from an hourly scan has no close of its own to end on.
 */
function SignalView({ item, price, sameDay, zone }: { item: FeedItem; price?: WirePrice; sameDay: FeedItem[]; zone?: string }) {
  const { read, ticker } = item;
  return (
    <>
      {read ? (
        <section aria-label="The change" className="terminal-panel space-y-[12px] rounded-panel p-[16px]">
          <HeadlineFigure label={atWords(item, zone)} value={STATUS_WORD[read.status]} note={beforeWords(read)} />
          {ticker && read.basis === 'daily' && read.day ? <ScoreLine symbol={ticker} day={read.day} /> : null}
        </section>
      ) : (
        <ListCard label="What changed">
          {item.status ? <PlainRow tall name="Direction" value={DIRECTION[item.status]} /> : null}
          {item.change ? <PlainRow tall name="Score moved" value={`${item.change > 0 ? '+' : ''}${item.change}`} /> : null}
        </ListCard>
      )}
      {read ? <ScoreLabel /> : null}
      {price || read?.momentum ? (
        <ListCard label="Price and what moved">
          {price ? <PlainRow tall name="Price" value={price.value} valueNote={price.sub} valueNoteTone={price.tone} /> : null}
          {read?.momentum ? <PlainRow tall name="What moved" second={read.momentum} /> : null}
        </ListCard>
      ) : null}
      {sameDay.length > 0 ? (
        <ListCard title="Headlines the same day">
          {sameDay.map((news) => (
            <HeadlineRow key={news.id} title={news.text} meta={[news.source, clockIn(news.time, zone)].filter(Boolean).join(' · ')} href={safeSourceUrl(news.url) ?? undefined} external />
          ))}
        </ListCard>
      ) : null}
      {ticker ? <Action wide href={`/tickers/${ticker}`}>Open {ticker}</Action> : null}
      <p className="text-xs text-ink-3">
        {read ? (read.basis === 'daily' ? 'Compared with the trading day before. ' : 'Compared with the scan before. ') : null}
        {price && !price.example ? 'Price: Yahoo Finance. ' : null}
        {read?.basis === 'daily' ? 'Prices read' : `${item.source},`} <LocalTime iso={item.time} />
      </p>
    </>
  );
}

/**
 * Latest news as explore-wire-v3.html draws it: what is new today by kind, a four-part switch, Everything or My names, a
 * card for each day with one tap a row and each company's price, two days at first, and one source line. A signal change
 * opens over the list on a phone and beside it on a laptop.
 */
export function LiveWire({
  items,
  solo = false,
  unread = [],
  unlisted = [],
  signals = [],
  companies,
  prices = {},
  connected = true,
  held,
  watched,
  book,
  zone,
  todayIso,
  marketToday,
  newsReadAt,
  newestOnly,
  disputed,
  children,
}: {
  items: FeedItem[];
  /** Solo records no signal changes and syncs no feeds, so its empty wire promises nothing. */
  solo?: boolean;
  /** The kinds whose read failed, so a gap here may not be a real one. */
  unread?: FeedKind[];
  /** Tickers Lyra has no company for. Their dates are left out, as /calendar leaves them out, unless the reader holds or watches the name. */
  unlisted?: string[];
  /** The scanned rows behind the events shown, for an opened event. */
  signals?: SignalRow[];
  /** Each scanned name's company and group, as /calendar passes it, so an opened event carries the same line under its title. */
  companies?: CalendarNames;
  /** The scan's own price and move for each name on the page it holds, by ticker. A name it does not hold has none. */
  prices?: Readonly<Record<string, WirePrice>>;
  /** Whether a news or calendar feed is connected here: an empty page says so when neither is. */
  connected?: boolean;
  /** An account's holdings and watchlist, apart: an opened event says which the name is in. A book kept on this device is read here. */
  held?: string[];
  watched?: string[];
  book?: BriefingBook;
  /** The reader's saved zone and today in it, both read on the server (as /calendar does), so the day headings are there from the first paint. Without today there are no headings. */
  zone?: string;
  todayIso?: string;
  /** Each market's own today, as /calendar passes it: an opened event says the same thing on both pages. */
  marketToday?: MarketDays;
  /** When the headlines were last read. */
  newsReadAt?: string | null;
  /** How many stories the news read stopped at, when it did: older ones are stored and not on this page. */
  newestOnly?: number;
  /** Reports left off because a correction and what it corrects carry one time. */
  disputed?: DisputedReport[];
  /** What stands after the days and before the source line. */
  children?: ReactNode;
}) {
  const names = useBookSymbols(book);
  const device = useDeviceBook(book?.mode === 'device');
  // What was chosen, and how far the list was opened, are there again on Back from a company's page.
  const [filter, setFilter] = useKeptChoice<'all' | FeedKind>('wire.filter', 'all', keptFilter);
  const [scope, setScope] = useKeptChoice<'all' | 'mine'>('wire.scope', 'all', keptScope);
  const [days, setDays] = useKeptChoice('wire.days', DAYS, keptDays);
  const [whole, setWhole] = useKeptChoice<string[]>('wire.whole', [], someNames);
  const [limit, setLimit] = useKeptChoice('wire.limit', PAGE, keptLimit);
  const [openId, setOpenId] = useState<string | null>(null);
  // At the 1280px boundary, opening a sheet can remove the page scrollbar. Keep the
  // opened view in a column throughout that change, including in WebKit.
  const beside = useBeside('sheet');
  const newSince = useNewSince('wire', newsReadAt);
  const isNew = (item: FeedItem) => item.kind === 'news' && !item.sample && newSince(item.readAt);

  // Sample and live rows never share one list (row 518, D3): with any live row on the wire the
  // sample rows are left off; only a wire with no live row at all shows its samples, marked once.
  const liveItems = items.filter((item) => !item.sample);
  const isLive = liveItems.length > 0;
  const kept = isLive ? liveItems : items;
  const samplesLeftOut = items.length - kept.length;
  const list = kept.filter((item) => item.kind !== 'event' || !item.ticker || !unlisted.includes(item.ticker) || names.includes(item.ticker));
  const mine = scope === 'mine' && isLive;
  const shown = list.filter((item) => (filter === 'all' || filter === item.kind) && (!mine || isAbout(item, names)));

  const grouped = todayIso ? byDay(shown, zone) : null;
  const groups = grouped
    ? grouped.slice(0, days).map(({ day, items: all }) => ({ day, all, rows: whole.includes(day) ? all : all.slice(0, DAY_ROWS) }))
    : [{ day: '', all: shown.slice(0, limit), rows: shown.slice(0, limit) }];
  const fresh = newWords(shown.filter(isNew).length);
  const older = grouped ? grouped.length > days : shown.length > limit;

  const opened = list.find((item) => item.id === openId) ?? null;
  // Whether the opened event's name is in the reader's own book. A sample book, or none, is nobody's.
  const eventTicker = opened?.event?.ticker?.toUpperCase();
  const own = book?.mode === 'device' ? device : book?.mode === 'account' ? { held: held ?? [], watched: watched ?? [] } : null;
  const inBook = (symbols: string[] | undefined) => !!eventTicker && !!symbols?.some((symbol) => symbol.toUpperCase() === eventTicker);
  const signal = opened?.kind === 'signal' ? opened : null;
  const sameDay = signal
    ? list.filter((item) => item.kind === 'news' && !item.sample && signal.ticker && isAbout(item, [signal.ticker]) && safeSourceUrl(item.url) && sameDayAs(signal, item, zone))
    : [];
  const empty = list.length === 0;
  const failedTab = !empty && shown.length === 0 && filter !== 'all' && unread.includes(filter) ? PART[filter] : null;
  const missing = unread.filter((kind) => filter === 'all' || filter === kind).map((kind) => PART[kind].name);

  const priceOf = (item: FeedItem) => (item.ticker ? prices[item.ticker.toUpperCase()] : undefined);
  const priced = groups.some(({ rows }) => rows.some((item) => { const price = priceOf(item); return price !== undefined && !price.example; }));
  const scored = groups.some(({ rows }) => rows.some((item) => item.kind === 'signal' && !item.sample && item.read));
  const openedBeside = beside && signal ? signal : null;
  // The rows that are buttons, in order: the cursor goes back to the one that was opened.
  const buttons = groups.flatMap(({ day, all, rows }) => [...rows.filter(opensHere).map(({ id }) => id), ...(day && all.length > rows.length ? [`rest of ${day}`] : [])]);
  const { list: listed, column } = useCursorBeside(beside, openedBeside?.id, buttons);
  const close = () => setOpenId(null);
  const view = signal ? <SignalView key={signal.id} item={signal} price={priceOf(signal)} sameDay={sameDay} zone={zone} /> : null;

  return (
    <Beside
      opened={
        openedBeside ? (
          <section ref={column} tabIndex={-1} aria-label={`${openedBeside.ticker ?? 'Signal change'} opened`} className={`${OPENED_COLUMN} space-y-3`}>
            <PageHeader title={openedBeside.ticker ?? 'Signal change'} sub={openedBeside.who} onBack={close} />
            {view}
          </section>
        ) : null
      }
    >
      <section aria-label="Feed" className="space-y-[12px]">
        <p role="status" className="sr-only">{shown.length} {shown.length === 1 ? 'item' : 'items'}</p>
        {/* Not where there is nothing to count: Solo's empty page, or a page whose every read failed. */}
        {todayIso && !(empty && (solo || unread.length > 0)) ? <TodayCard items={list} names={names} unread={unread} todayIso={todayIso} zone={zone} /> : null}
        {/* Under the card that counts the examples; with no card, only while an example is on show. */}
        {!isLive && !empty && (todayIso || shown.length > 0) && (
          <div className="flex flex-wrap items-center gap-[8px] text-xs text-ink-2">
            <DataMark kind="sample" />
            <p>Rows tagged &quot;sample&quot; are examples, not real news.</p>
          </div>
        )}
        <Segmented label="Show" value={filter} onChange={setFilter} options={FILTERS} />
        {isLive && (
          <Chips label="Whose names" options={[{ value: 'all', label: 'Everything' }, { value: 'mine', label: 'My names' }]} value={scope} onChange={setScope} />
        )}

        {!empty && !failedTab && missing.length > 0 && (
          <p className="text-xs leading-snug text-ink-3">Could not be read just now: {missing.join(', ')}. This list may be incomplete.</p>
        )}

        {empty ? (
          unread.length > 0 ? (
            <>
              <Notice kind="trouble" headline="Latest news could not be read just now" />
              <TryAgain />
            </>
          ) : solo ? (
            <Notice headline="Nothing here" lines={['Solo keeps no history of signal changes and has no news feed.', 'Coming dates are in Calendar.']} />
          ) : (
            <Notice headline="Nothing on the wire yet." lines={[connected ? 'Headlines and dates appear as Lyra reads them.' : 'No news or calendar feed is connected here.']} />
          )
        ) : failedTab ? (
          <>
            <Notice kind="trouble" headline={failedTab.failed} lines={[failedTab.why, failedTab.rest]} />
            <TryAgain />
          </>
        ) : shown.length === 0 ? (
          <>
            {mine
              ? <Notice headline={names.length > 0 ? 'No matching items for your names.' : 'You have no names here yet'} lines={names.length > 0 ? undefined : ['Names you watch or hold appear here.']} />
              : <Notice headline="Nothing of this kind yet" />}
            {mine && <Action quiet wide onClick={() => setScope('all')}>Show everything</Action>}
          </>
        ) : (
          <div ref={listed} className="space-y-[12px]">
            {fresh ? <p className="text-xs text-ink-3">{fresh}</p> : null}
            {groups.map(({ day, all, rows }) => (
              <ListCard key={day} title={todayIso && day ? dayHeading(day, todayIso) : undefined} label={day ? undefined : 'Newest first'}>
                {rows.map((item) => <WireRow key={item.id} item={item} price={priceOf(item)} zone={zone} picked={openedBeside === item} fresh={isNew(item)} onOpen={() => setOpenId(item.id)} />)}
                {day && all.length > rows.length ? <PlainRow tall chevron name={`Show ${all.length - rows.length} more`} onClick={() => setWhole([...whole, day])} /> : null}
              </ListCard>
            ))}
          </div>
        )}

        {older && (
          <Action quiet wide onClick={() => (grouped ? setDays(days + DAYS) : setLimit(limit + PAGE))}>
            Show older
          </Action>
        )}
        {samplesLeftOut > 0 && (
          <p className="text-xs text-ink-3">
            {`${samplesLeftOut} sample ${samplesLeftOut === 1 ? 'row is' : 'rows are'} left off, so sample and live rows are never mixed in one list.`}
          </p>
        )}
        {list.filter((item) => item.kind === 'signal' && !item.sample).length >= MOST_SIGNALS && (
          <p className="text-xs text-ink-3">{`Signals are the ${MOST_SIGNALS} largest score changes.`}</p>
        )}
        {newestOnly && !empty && (filter === 'all' || filter === 'news') ? (
          <p className="text-xs text-ink-3">{`News comes from the newest ${newestOnly} stored stories: open a company for its own latest.`}</p>
        ) : null}
        {filter === 'all' || filter === 'news' ? <DisputedReports reports={mine ? disputed?.filter(({ symbols }) => symbols?.some((symbol) => names.includes(symbol))) : disputed} zone={zone} /> : null}
        {children}
        {/* A signal change on show is about its score: the line is said once, here or in the change opened beside the list. */}
        {scored && !openedBeside && <ScoreLabel />}
        {!empty && <SourceLine source={sourceWords(list, newsReadAt, zone, todayIso, priced)} />}

        <DetailDrawer back open={Boolean(signal) && !beside} title={signal?.ticker ?? 'Signal change'} subtitle={signal?.who ?? ''} onClose={close}>
          {beside ? null : view}
        </DetailDrawer>
        <CalendarEventDrawer event={opened?.event ?? null} names={companies} signals={signals} source="live" todayIso={todayIso} marketToday={marketToday} time={opened?.clock}
          held={inBook(own?.held)} watched={inBook(own?.watched)} onClose={close} />
      </section>
    </Beside>
  );
}
