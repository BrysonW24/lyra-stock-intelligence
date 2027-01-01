import Link from 'next/link';
import { ArrowUpRight, ChevronRight } from 'lucide-react';
import { LogoTile } from '@/components/LogoTile';
import { ICON, Tag } from '@/components/ScreenKit';
import { loadsAhead } from '@/components/kitLink';
import type { RowPrice } from '@/components/radar/useRowCloses';
import type { LiveFiling } from '@/lib/sec/filings-live';
import { kindOf } from './filing-kinds';
import { filingTitle } from './filings-words';

const MOVE = { up: 'text-positive', down: 'text-negative-soft', flat: 'text-ink-2' } as const;

/**
 * One filing, as explore-filings-v3.html draws it: the company with its price and the day's move, then across the whole
 * row what was filed, and its kind's dot, its form and the arrow. The whole row is one tap. The arrow says where it
 * goes: out to SEC EDGAR in a new tab (`external`), or on in Lyra. `onOpen` opens it beside the list on a laptop. A
 * company with no price read shows none.
 */
export function FilingRow({ filing, price, href, external = false, onOpen, picked = false }: {
  filing: LiveFiling;
  price?: RowPrice;
  /** The filing on SEC EDGAR, or its page in Lyra. Not followed with `onOpen`. */
  href: string;
  external?: boolean;
  onOpen?: () => void;
  picked?: boolean;
}) {
  const kind = kindOf(filing);
  const Arrow = external ? ArrowUpRight : ChevronRight;
  const inside = (
    <>
      <span data-name-row className="flex min-w-0 items-center gap-[12px]">
        <LogoTile symbol={filing.symbol} name={filing.name} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-semibold text-ink">{filing.symbol}</span>
          <span className="block break-words text-xs text-ink-3">{filing.name}</span>
        </span>
        {price ? (
          <span data-price className="shrink-0 text-right font-mono tabular-nums">
            <span className="block text-body font-semibold text-ink">{price.value}</span>
            {price.sub ? <span className={`block whitespace-pre-line text-sub font-semibold ${MOVE[price.tone]}`}>{price.sub}</span> : null}
          </span>
        ) : null}
      </span>
      <span className="flex min-w-0 flex-wrap items-center gap-[6px]">
        <span className="min-w-0 basis-full break-words text-sub leading-[1.35] text-ink">{filingTitle(filing.form, filing.covers)}</span>
        <span aria-hidden data-kind={kind.kind} className={`h-[10px] w-[10px] shrink-0 rounded-full ${kind.dot}`} />
        <Tag kind="plain">{filing.form}</Tag>
        <Arrow aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
      </span>
    </>
  );
  const look = `flex w-full min-w-0 flex-col gap-[6px] pb-[12px] pt-[10px] text-left transition${picked ? '' : ' hover:bg-panel'}`;
  return (
    <li data-picked={picked || undefined} className={`border-b border-line last:border-b-0${picked ? ' -mx-4 bg-blue-tint px-4' : ''}`}>
      {onOpen ? (
        <button type="button" onClick={onOpen} aria-current={picked || undefined} className={look}>{inside}</button>
      ) : external ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={look}>{inside}</a>
      ) : (
        <Link href={href} prefetch={loadsAhead(href)} className={look}>{inside}</Link>
      )}
    </li>
  );
}
