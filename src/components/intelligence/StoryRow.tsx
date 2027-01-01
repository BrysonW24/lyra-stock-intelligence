import { Fragment } from 'react';
import Link from 'next/link';
import { ChevronRight } from 'lucide-react';
import { ICON, Tag } from '@/components/ScreenKit';
import { loadsAhead } from '@/components/kitLink';
import { MovesBar } from '@/components/intelligence/MovesBar';
import { moveCounts, type NamePrice, type StoryMoves } from '@/components/intelligence/story-moves';
import { namesWord } from '@/components/intelligence/story-words';
import type { IntelligenceItem } from '@/lib/intelligence';
import { outletWords } from '@/lib/news/outlet-name';

/**
 * A story in the feed, as explore-intelligence-v3.html draws it: its headline, where it is from and how many names it
 * is about, then how those names moved, as a bar and in words. The whole row is one tap. A story about one name has
 * that name's own move in place of a bar, which would be all one colour.
 */
export function StoryRow({ item, href, moves, prices, fresh = false }: { item: IntelligenceItem; href: string; moves?: StoryMoves | null; prices: Record<string, NamePrice>; /** Read by Lyra since the reader last opened the page. */ fresh?: boolean }) {
  const [only] = item.tickers;
  const one = item.tickers.length === 1;
  const words = !moves ? [] : one ? [`${only} ${prices[only!]?.sub ?? ''}`.trim()] : moveCounts(moves);
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} prefetch={loadsAhead(href)} className="grid min-h-[52px] content-center gap-[6px] pb-[12px] pt-[10px] transition hover:bg-panel">
        <span className="flex items-center gap-[12px]">
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 text-body font-semibold leading-[1.3] text-ink">{item.headline}</span>{' '}
            <span data-whole-line className="block truncate text-xs text-ink-3">
              {[outletWords(item), item.tickers.length ? namesWord(item.tickers.length) : ''].filter(Boolean).join(' · ')}
            </span>
          </span>
          <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
        </span>{' '}
        {moves && !one ? <MovesBar moves={moves} /> : null}
        {fresh || words.length > 0 ? (
          <span className="flex flex-wrap gap-[6px]">
            {fresh ? <><Tag>New</Tag>{' '}</> : null}
            {/* The space is for a screen reader, which would run the counts together. */}
            {words.map((word) => <Fragment key={word}><Tag kind="plain">{word}</Tag>{' '}</Fragment>)}
          </span>
        ) : null}
      </Link>
    </li>
  );
}
