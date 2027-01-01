import { Sentences } from '@/components/Sentences';
import { Action, HeadlineFigure, Notice, SourceLine } from '@/components/ScreenKit';
import { safeSourceUrl } from '@/components/SourceLink';
import { MovesBar } from '@/components/intelligence/MovesBar';
import { StoryNames } from '@/components/intelligence/StoryNames';
import { mostMoved, type NamePrice, type StoryMoves } from '@/components/intelligence/story-moves';
import { namesWord, readWords, storyHref } from '@/components/intelligence/story-words';
import { writtenDay } from '@/lib/local-day';
import { creditedArticleAddress, inReportWindow, reportDay, reportOrder } from '@/lib/market-story/distinct-reports';
import type { development } from '@/lib/news/development';
import type { IntelligenceItem } from '@/lib/intelligence';
import type { ScanLines } from '@/lib/watch-lines';

/** Accept only a real, zoned calendar instant; Date.parse alone normalizes impossible days. */
function storyInstant(value: string | null | undefined): number | null {
  const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/);
  if (!match) return null;
  const [, year, month, day, hour, minute, second, offset] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (date.toISOString().slice(0, 10) !== `${year}-${month}-${day}` ||
      Number(hour) > 23 || Number(minute) > 59 || Number(second ?? 0) > 59 ||
      (offset !== 'Z' && (Number(offset.slice(1, 3)) > 23 || Number(offset.slice(4)) > 59))) return null;
  const instant = Date.parse(value!);
  return Number.isFinite(instant) ? instant : null;
}

/** How many names an opened story lists before Show all, as the render draws it. */
export const NAMES_AT_FIRST = 4;

/**
 * One story, as explore-intelligence-v3.html draws it opened: the headline, how its names moved as the figure and one
 * bar, then each name with its price, its move and its last 30 days, and the way to the article itself. A story about
 * one name has no figure of its own, because that name's row says it.
 */
export function IntelligenceStory({
  item,
  timeline = [],
  timelineIncomplete = false,
  source,
  names,
  prices = {},
  priceFrom = null,
  moves = null,
  lines,
  allNames = false,
  updatedAt = null,
  zone,
  name = null,
  fromTicker = false,
}: {
  item: IntelligenceItem;
  timeline?: ReturnType<typeof development>;
  timelineIncomplete?: boolean;
  source: 'live' | 'sample';
  /** Each name's company. */
  names: Record<string, string>;
  /** The price and move of each name the scan holds. */
  prices?: Record<string, NamePrice>;
  /** Whose the listed names' prices are ("Prices: Yahoo Finance"), or null when none of them has one. */
  priceFrom?: string | null;
  /** How the story's names moved, or null when no move was read. */
  moves?: StoryMoves | null;
  /** The listed names' last 30 days, still being read when the page is drawn. */
  lines?: Promise<ScanLines>;
  /** Every name, after Show all. */
  allNames?: boolean;
  /** When the news was last read, for a story with no time of its own. */
  updatedAt?: string | null;
  zone: string;
  /** The name the feed was on when the story was opened, kept through Show all. */
  name?: string | null;
  /** Opened from that name's own page, kept through Show all so Back still returns there. */
  fromTicker?: boolean;
}) {
  const superseded = timeline.find(entry => entry.id === item.id && (entry.kind === 'Superseded' || entry.kind === 'Disputed'));
  const tickers = item.tickers;
  const listed = allNames ? tickers : tickers.slice(0, NAMES_AT_FIRST);
  const summary = item.summary && item.summary !== item.headline ? item.summary : null;
  // Only a real web address is linked, as SourceLink does: anything else is not a link at all.
  const link = source === 'live' ? safeSourceUrl(item.sourceUrl) : null;
  const storyRead = storyInstant(item.sourceReadAt);
  const feedUpdated = storyInstant(updatedAt);
  const readAt = storyRead !== null ? item.sourceReadAt : feedUpdated !== null ? updatedAt : null;
  const read = readAt ? readWords(readAt, zone) : '';
  const published = storyInstant(item.publishedAt);
  const observed = storyRead ?? feedUpdated;
  const reversed = published !== null && observed !== null && !!readAt && reportOrder(item.publishedAt) > reportOrder(readAt);
  const conflict = storyRead !== null ? 'Time conflicts with the story read.' : 'Time conflicts with the feed update.';
  const publishedWhen = published !== null && !reversed ? readWords(item.publishedAt, zone) : '';
  const afterPublication = (stamp?: string) => {
    const value = storyInstant(stamp);
    return stamp && value !== null && published !== null && inReportWindow(stamp, item.publishedAt, readAt)
      ? readWords(stamp, zone) : null;
  };
  const edit = afterPublication(item.editSeenAt);
  const updatedDay = reportDay(item.publisherUpdatedAt);
  const updated = updatedDay && published !== null && inReportWindow(updatedDay, item.publishedAt, readAt)
    ? `${writtenDay(updatedDay)} (time unavailable)` : afterPublication(item.publisherUpdatedAt);
  const original = creditedArticleAddress(item.originalUrl) ? safeSourceUrl(item.originalUrl) : null;
  const eventDay = reportDay(item.eventAt);
  const event = eventDay ? `${writtenDay(eventDay)} (time unavailable)`
    : item.eventAt && storyInstant(item.eventAt) !== null ? readWords(item.eventAt, zone) : null;
  const from = [read ? `${storyRead !== null ? 'Read' : 'Feed updated'} ${read}` : 'News: Finnhub', item.publisherUnknown ? 'Publisher unknown' : '', link ? '' : 'No link stored for this story', priceFrom].filter(Boolean).join(' · ');

  return (
    <div className="space-y-[12px]">
      {source === 'sample' ? <Notice kind="caution" headline="Sample headlines." lines={['Not real news.']} /> : null}
      <section className="terminal-panel space-y-[12px] rounded-panel p-[16px]" aria-label="The story">
        <div>
          <h2 className="text-body font-[650] text-ink">{superseded?.kind === 'Disputed' ? <Sentences plain headline="Conflicting versions have the same publication time." lines={["Check the publisher."]} /> : superseded ? <Sentences plain headline="The publisher issued a correction." lines={["Check the latest version below."]} /> : item.headline}</h2>
          {summary && !superseded ? <p className="mt-[4px] text-sub text-ink-2">{summary}</p> : null}
          {source === 'live' ? (
            <div className="mt-[12px] space-y-[2px] text-caption text-ink-2" aria-label="Story dates">
              <p>Event date: {event ?? 'Not available in Lyra’s story data.'}</p>
              <p>Published: {reversed ? conflict : publishedWhen || 'Time not known.'}</p>
              <p>Publisher update: {updated ?? 'Time not provided.'}</p>
              {edit && <p>Lyra first saw an edit {edit}.</p>}
              {edit && item.revisedPublication && item.revisedPublication !== item.publishedAt && storyInstant(item.revisedPublication) !== null &&
                (!readAt || reportOrder(item.revisedPublication) <= reportOrder(readAt)) &&
                <p>Revised publication time: {readWords(item.revisedPublication, zone)}</p>}
              <p>Times shown in {zone ?? 'Australia/Sydney'}.</p>
            </div>
          ) : null}
        </div>
        {moves && tickers.length > 1 ? (
          <>
            <HeadlineFigure
              label={`Names in this story${moves.day ? `, ${moves.day}` : ''}`}
              value={mostMoved(moves)}
              note={moves.unread > 0 ? `Move not read for ${moves.unread} more` : undefined}
            />
            <MovesBar moves={moves} keyed />
          </>
        ) : tickers.length > 1 ? (
          <p className="text-sub text-ink-2">Tagged to {namesWord(tickers.length)} Lyra scans.</p>
        ) : null}
      </section>
      {source === 'live' && !reversed && (timeline.length > 0 || timelineIncomplete) && (
        <section className="terminal-panel space-y-[12px] rounded-panel p-[16px]" aria-label="Story timeline">
          <h2 className="text-body font-semibold text-ink">How this story developed</h2>
          {timelineIncomplete ? <p className="text-caption text-ink-2">Some linked reports could not be loaded.</p> : null}
          <ol className="space-y-3 border-l border-line pl-3">
            {timeline.map(entry => {
              const url = safeSourceUrl(entry.url);
              return (
                <li key={entry.id} className="text-sub">
                  <p className="text-caption text-ink-2"><time dateTime={entry.at}>{entry.dayOnly ? `${writtenDay(entry.at)} (time unavailable)` : readWords(entry.at, zone)}</time> · {entry.kind}</p>
                  {url ? <a className="block min-h-[44px] py-2 text-blue-info underline" href={url} target="_blank" rel="noopener noreferrer">{entry.outlet} · {entry.title}</a>
                    : <p>{entry.outlet} · {entry.title}</p>}
                </li>
              );
            })}
          </ol>
          {original && original !== link ? <a href={original} target="_blank" rel="noopener noreferrer" className="block min-h-[44px] py-2 text-blue-info underline">Read the original article</a>
            : !original && !timeline.some(entry => entry.kind === 'Credited original') && <p className="text-caption text-ink-2"><Sentences plain headline="Original publisher unconfirmed." lines={["The earliest report shown may be a copy."]} /></p>}
        </section>
      )}
      {listed.length ? (
        <StoryNames
          tickers={listed}
          companies={names}
          prices={prices}
          lines={lines}
          more={listed.length < tickers.length ? { label: `Show all ${tickers.length}`, href: storyHref(item.id, name, true, fromTicker) } : undefined}
        />
      ) : null}
      {link ? <Action wide href={link} external>{item.publisherUnknown ? 'Read the story' : `Read at ${item.opensAt ?? item.sourceName}`}</Action> : null}
      {source === 'sample' ? <SourceLine words="A sample headline, not real news" /> : <SourceLine source={from} />}
    </div>
  );
}
