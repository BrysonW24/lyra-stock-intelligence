import { Action, HeadlineFigure, Notice, SourceLine } from '@/components/ScreenKit';
import { safeSourceUrl } from '@/components/SourceLink';
import { MovesBar } from '@/components/intelligence/MovesBar';
import { StoryNames } from '@/components/intelligence/StoryNames';
import { mostMoved, type NamePrice, type StoryMoves } from '@/components/intelligence/story-moves';
import { namesWord, readWords, storyHref } from '@/components/intelligence/story-words';
import type { IntelligenceItem } from '@/lib/intelligence';
import type { ScanLines } from '@/lib/watch-lines';

/** How many names an opened story lists before Show all, as the render draws it. */
export const NAMES_AT_FIRST = 4;

/**
 * One story, as explore-intelligence-v3.html draws it opened: the headline, how its names moved as the figure and one
 * bar, then each name with its price, its move and its last 30 days, and the way to the article itself. A story about
 * one name has no figure of its own, because that name's row says it.
 */
export function IntelligenceStory({
  item,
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
  const tickers = item.tickers;
  const listed = allNames ? tickers : tickers.slice(0, NAMES_AT_FIRST);
  const summary = item.summary && item.summary !== item.headline ? item.summary : null;
  // Only a real web address is linked, as SourceLink does: anything else is not a link at all.
  const link = source === 'live' ? safeSourceUrl(item.sourceUrl) : null;
  const readAt = item.sourceReadAt ?? updatedAt;
  const read = readAt ? readWords(readAt, zone) : '';
  const from = [read ? `Read ${read}` : 'News: Finnhub', link ? '' : 'No link stored for this story', priceFrom].filter(Boolean).join(' · ');

  return (
    <div className="space-y-[12px]">
      {source === 'sample' ? <Notice kind="caution" headline="Sample headlines." lines={['Not real news.']} /> : null}
      <section className="terminal-panel space-y-[12px] rounded-panel p-[16px]" aria-label="The story">
        <div>
          <h2 className="text-body font-[650] text-ink">{item.headline}</h2>
          {summary ? <p className="mt-[4px] text-sub text-ink-2">{summary}</p> : null}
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
      {listed.length ? (
        <StoryNames
          tickers={listed}
          companies={names}
          prices={prices}
          lines={lines}
          more={listed.length < tickers.length ? { label: `Show all ${tickers.length}`, href: storyHref(item.id, name, true, fromTicker) } : undefined}
        />
      ) : null}
      {link ? <Action wide href={link} external>Read at {item.opensAt ?? item.sourceName}</Action> : null}
      {source === 'sample' ? <SourceLine words="A sample headline, not real news" /> : <SourceLine source={from} />}
    </div>
  );
}
