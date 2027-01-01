/**
 * Small charts side by side for things with no logo: the holding tile's frame, with a name in place of a logo.
 * Two shapes, both drawn in the version 3 screens. A price tile, as explore-commodities-v3.html draws gold and crude
 * oil and explore-charts-v3.html a market: the name with the change over the line, the line, then the price with the
 * newest move. A figure tile, as explore-economy-v3.html draws the cash rate: the name, the figure, a grey line, then a
 * few quiet words. A theme on Themes (explore-themes-v3.html) is a figure tile with an `icon`, its move in green or red
 * as the figure, and a dot before its last words. `HoldingTiles` (ScreenKitCharts.tsx) is for shares, which have a
 * logo, and `MarketTiles` for the four regions on Home, whose move is the figure.
 */
import type { LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { ICON } from '@/components/ScreenKit';
import { lineRangeWords, LineDays, oneScale, SeriesDot, Spark, type SeriesSlot } from '@/components/ScreenKitCharts';
import { SKELETON } from '@/components/phone/Figure';
import { loadsAhead } from '@/components/kitLink';

const TONE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2', quiet: 'text-ink-3' } as const;

/**
 * One tile. `since` is the change over the line as printed ("+2.0%"), beside the name. `figure` is a figure that is
 * not a price ("4.85%", or "Not read"), over the line. `values` is the line: leave it out where there is no real
 * series, and no line is drawn. For a price it is percent from the line's own start (`percentFromStart`), so every
 * price tile in the card is on one scale. `plain` is for a figure that is not a price: the line is grey and keeps its
 * own scale, as a rate and a count cannot share one. `price` is the last figure and `day` the words beside it, under
 * the line: the newest move ("+1.0%", toned), or what the figure is for ("Sep qtr", `dayTone="quiet"`).
 */
export type SeriesTile = {
  name: string;
  /**
   * A small icon before the name, as explore-themes-v3.html draws each theme. The name then keeps room for two lines, so
   * the figures and lines of two tiles side by side sit level. Below 440px the icon makes way for long words such as Semiconductors.
   */
  icon?: LucideIcon;
  since?: string;
  sinceTone?: keyof typeof TONE;
  figure?: string;
  /** Where the figure is itself a rise or a fall ("+1.9%"). Left out, it is in ink. */
  figureTone?: keyof typeof TONE;
  values?: Array<number | null>;
  plain?: boolean;
  /**
   * A figure tile whose figure is still being asked for: grey shapes hold its room and its line's, so the tile keeps its
   * height. Its name, its note and its link are there already, and the link is the same one when the figure arrives.
   */
  reading?: boolean;
  /** The days of the line's first and last figure (YYYY-MM-DD), under it. Only where the card's lines do not share them. */
  days?: { from: string; to: string };
  price?: string;
  day?: string;
  dayTone?: keyof typeof TONE;
  /** A few quiet words at the foot, such as "Held, 9 Dec" or "Close Tue 22 Dec". They wrap and are never cut. A list is one thing to a line. */
  note?: string | string[];
  /** A dot in a series colour before those words (the first line of a list), where a key over the tiles names what the colour says (`ChartKeys`). */
  noteSlot?: SeriesSlot;
  /** The whole tile in one sentence, for a screen reader: what the figure is, its day, and what each move is against. */
  said?: string;
  /** The page the tile opens. Without one, and without `onOpen`, the tile opens nothing, as for a figure that was not read. */
  href?: string;
  /** `false` waits for the tap before the page is loaded, for a card of many tiles whose pages each read their own figures. */
  prefetch?: boolean;
  /** Opens the tile's chart in place, as Charts puts the one pressed in the lead: the tile is then a button. Wins over `href`. */
  onOpen?: () => void;
  /**
   * What the tile opens is showing beside the list. A screen reader hears it as the current one, so pass it only
   * where the chart really is beside the list, which is from 1280: on a phone it would name a chart that is not there.
   */
  picked?: boolean;
};

/** Two across. `label` names the list ("Materials with a daily price"). Price lines share one scale, named once under the tiles. */
export function SeriesTiles({ tiles, label }: { tiles: SeriesTile[]; label: string }) {
  if (tiles.length === 0) return null;
  const range = oneScale(tiles.map(({ values, plain }) => (plain ? undefined : values)));
  return (
    <>
      <ul data-stack aria-label={label} aria-busy={tiles.some(({ reading }) => reading) || undefined} className="grid grid-cols-2 gap-[8px]">
        {tiles.map(({ name, icon: Icon, since, sinceTone = 'flat', figure, figureTone, reading = false, values, plain = false, days, price, day, dayTone = 'flat', note, noteSlot, said, href, prefetch, onOpen, picked = false }) => {
          const look = `grid min-h-11 w-full min-w-0 content-start gap-[6px] rounded-control border border-line p-[8px] text-left${Icon ? ' max-[374px]:px-[4px]' : ''}${picked ? ' xl:border-blue xl:bg-blue-tint' : ''}`;
          const inside: ReactNode = (
            <>
              <span className={`flex min-w-0 gap-x-[8px] text-small ${Icon ? 'min-h-[40px] items-start' : 'flex-wrap items-baseline'}`}>
                {Icon ? <Icon aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="mt-[2px] shrink-0 text-ink-3 max-[439px]:hidden" /> : null}
                <span className={`min-w-0 break-words text-sub font-semibold text-ink${Icon ? ' max-[374px]:text-small' : ''}`}>{name}</span>
                {since ? <span data-tile-since className={`tabular-nums ${TONE[sinceTone]}`}>{since}</span> : null}
              </span>
              {figure ? <span data-tile-figure className={`block break-words text-body font-semibold tabular-nums ${figureTone ? TONE[figureTone] : 'text-ink'}`}>{figure}</span> : null}
              {reading ? (
                <>
                  <span aria-hidden data-skeleton className={`block h-[24px] w-[56px] ${SKELETON}`} />
                  <span aria-hidden data-skeleton className={`block h-[36px] ${SKELETON}`} />
                </>
              ) : null}
              {values ? <Spark values={values} wide plain={plain} range={plain ? undefined : range} /> : null}
              {days && values ? <LineDays from={days.from} to={days.to} /> : null}
              {price || day ? (
                <span className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-[8px] text-small tabular-nums">
                  {price ? <span className="text-sub font-semibold text-ink">{price}</span> : null}
                  {day ? <span data-tile-day className={TONE[dayTone]}>{day}</span> : null}
                </span>
              ) : null}
              {(typeof note === 'string' ? [note] : note ?? []).filter(Boolean).map((line, place) =>
                noteSlot === undefined || place > 0 ? (
                  <span key={line} data-tile-note className="block break-words text-small text-ink-3">{line}</span>
                ) : (
                  <span key={line} data-tile-note className="flex items-start gap-[6px] text-small">
                    <span className="flex h-[1lh] shrink-0 items-center">
                      <SeriesDot slot={noteSlot} />
                    </span>
                    <span className="min-w-0 break-words text-ink-3">{line}</span>
                  </span>
                )
              )}
            </>
          );
          return (
            <li key={name} className="flex min-w-0">
              {onOpen ? (
                <button type="button" onClick={onOpen} aria-label={said} aria-current={picked || undefined} data-picked={picked || undefined} className={`${look} transition hover:bg-well`}>
                  {inside}
                </button>
              ) : href ? (
                <Link href={href} prefetch={loadsAhead(href, prefetch)} aria-label={said} aria-current={picked || undefined} data-picked={picked || undefined} className={`${look} transition hover:bg-well`}>
                  {inside}
                </Link>
              ) : (
                <div className={look}>
                  {inside}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {range ? (
        <p data-line-range className="mt-[8px] text-xs text-ink-3">Every chart runs from {lineRangeWords(range)}.</p>
      ) : null}
    </>
  );
}
