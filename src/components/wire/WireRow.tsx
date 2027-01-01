import { Activity, CalendarDays, Newspaper, type LucideIcon } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { IconTile, Tag, type TileGroup } from '@/components/ScreenKit';
import { SeriesDot } from '@/components/ScreenKitCharts';
import { HeadlineLinks } from '@/components/market-story/HeadlineLinks';
import { safeSourceUrl } from '@/components/SourceLink';
import { KIND_SLOT, alsoWords, fromWords, whatWords, whenWords } from '@/components/wire/words';
import type { FeedItem, FeedKind } from '@/lib/feed';

/** A name's price and its move that day, worked out by the page from the scan. */
export type WirePrice = { value: string; sub?: string; tone: 'up' | 'down' | 'flat'; example?: boolean };

const TONE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/** For an item about no one company, which has no logo and no price. */
const TILE: Record<FeedKind, { icon: LucideIcon; group: TileGroup }> = {
  signal: { icon: Activity, group: 'discover' },
  news: { icon: Newspaper, group: 'research' },
  event: { icon: CalendarDays, group: 'practice' },
};

/** Whether a tap opens something inside Lyra: a signal change or a calendar event, never an example. */
export const opensHere = (item: FeedItem) => !item.sample && (item.kind === 'signal' || Boolean(item.event));

/**
 * One item of Latest news, as explore-wire-v3.html draws it: the company and its price, what happened across the whole
 * row, then its kind's dot, where it came from and when. One tap a row: a signal change or an event opens its view, a
 * headline opens the page it was read from, and a row with nothing to open is plain. No link sits inside another.
 */
export function WireRow({ item, price, zone, picked = false, fresh = false, onOpen }: { item: FeedItem; price?: WirePrice; zone?: string; picked?: boolean; /** Read by Lyra since the reader last opened the page. */ fresh?: boolean; onOpen: () => void }) {
  const url = item.kind === 'news' && !item.sample ? safeSourceUrl(item.url) : null;
  const time = whenWords(item, zone);
  const also = alsoWords(item);
  const what = <span className="min-w-0 flex-1 break-words text-sub leading-[1.35] text-ink">{whatWords(item)}</span>;
  const body = (
    <>
      {item.ticker ? (
        <>
          <span data-name-row className="flex items-center gap-[12px]">
            <LogoTile symbol={item.ticker} name={item.company} />
            <span className="min-w-0 flex-1">
              <span data-whole-line className="block truncate text-body font-semibold text-ink">{item.ticker}</span>{' '}
              {item.company ? <span data-whole-line className="block truncate text-xs text-ink-3">{item.company}</span> : null}
            </span>{' '}
            {price ? (
              <span className="shrink-0 text-right font-mono tabular-nums">
                <span className="block text-body font-semibold text-ink">{price.value}</span>{' '}
                {price.sub ? <span className={`block whitespace-pre-line text-sub font-semibold ${TONE[price.tone]}`}>{price.sub}</span> : null}
              </span>
            ) : null}
          </span>{' '}
          <span className="flex">{what}</span>
        </>
      ) : (
        <span className="flex items-center gap-[12px]">
          <IconTile {...TILE[item.kind]} row />
          {what}
        </span>
      )}{' '}
      <span className="flex min-w-0 flex-wrap items-center gap-[6px]">
        <SeriesDot slot={KIND_SLOT[item.kind]} />
        {fresh ? <><Tag>New</Tag>{' '}</> : null}
        <Tag kind="plain">{fromWords(item, Boolean(url))}</Tag>{' '}
        {time ? <Tag kind="plain">{time}</Tag> : null}
        {also ? <>{' '}<Tag kind="plain">{also}</Tag></> : null}
      </span>
    </>
  );
  const look = 'grid min-h-[52px] w-full gap-[6px] pb-[12px] pt-[10px] text-left';
  return (
    <li data-picked={picked || undefined} className={`border-b border-line last:border-b-0${picked ? ' -mx-4 bg-blue-tint px-4' : ''}`}>
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className={`${look} transition hover:bg-panel`}>{body}</a>
      ) : opensHere(item) ? (
        <button type="button" onClick={onOpen} aria-current={picked || undefined} className={`${look} transition ${picked ? '' : 'hover:bg-panel'}`}>{body}</button>
      ) : (
        <div className={look}>{body}</div>
      )}
      {url && <HeadlineLinks links={item.headlineLinks} zone={zone} />}
    </li>
  );
}
