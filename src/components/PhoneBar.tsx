'use client';

import { LayoutGrid } from 'lucide-react';
import Link from 'next/link';
import type { Ref } from 'react';
import { AskTab } from '@/components/AskTab';
import type { PhoneBarContents } from '@/components/between-pages';

/**
 * One item of the phone's bottom bar. Six share the bar evenly, which at 320 leaves each 52px: less than "Portfolio"
 * in bold, so it touched "Watchlist". Below 366 each takes the room its own label needs and they share what is left.
 * The room kept is the label's in bold (the `after` copy, which draws nothing), so no item moves when another is chosen.
 */
const BAR_ITEM = 'flex min-h-11 min-w-11 flex-1 max-[365px]:flex-auto flex-col items-center justify-center gap-[2px] py-[7px] text-[12px]';
const BAR_LABEL = "whitespace-nowrap leading-[17px] tracking-tight max-[365px]:flex max-[365px]:flex-col max-[365px]:items-center max-[365px]:after:invisible max-[365px]:after:block max-[365px]:after:h-0 max-[365px]:after:overflow-hidden max-[365px]:after:font-semibold max-[365px]:after:content-[attr(data-bar-label)]";

/** Boundary-aware: /paper-bot must not also light up /paper (startsWith without the '/' boundary). */
export const isOnPage = (pathname: string, href: string) => (href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(href + '/'));

/** Explore is lit on a page its menu lists, unless one of the bar's own tabs already is. */
export const exploreIsLit = (bar: PhoneBarContents, pathname: string) =>
  bar.explorePages.some((href) => isOnPage(pathname, href)) && !bar.items.some((item) => isOnPage(pathname, item.href));

/**
 * The phone's bottom bar. A page's shell draws it, and FrameBar draws the same one while the next page is on its way.
 * With no `onExplore` there is no page yet to open Explore over, so that one item waits; every tab still works.
 */
export function PhoneBar({ bar, pathname, pageFigures = false, scrollRef, onExplore, exploreOpen = false }: {
  bar: PhoneBarContents;
  pathname: string;
  pageFigures?: boolean;
  scrollRef?: Ref<HTMLDivElement>;
  onExplore?: () => void;
  exploreOpen?: boolean;
}) {
  const exploreLit = exploreIsLit(bar, pathname);
  return (
    <nav
      className={`glass-chrome fixed bottom-0 left-0 right-0 z-30 border-t border-line ${bar.daily ? 'lg:hidden' : 'xl:hidden'}`}
      style={{
        paddingBottom: 'max(env(safe-area-inset-bottom), 14px)',
        paddingLeft: 'env(safe-area-inset-left)',
        paddingRight: 'env(safe-area-inset-right)',
      }}
      aria-label="Primary"
      data-phone-bar
    >
      <div ref={scrollRef} className="flex items-stretch px-[2px] pt-[6px]">
        {bar.items.map((item) => (
          <Link
            href={item.href}
            key={item.href}
            aria-current={isOnPage(pathname, item.href) ? 'page' : undefined}
            className={`${BAR_ITEM} transition ${
              isOnPage(pathname, item.href) ? 'font-semibold text-blue-info' : 'text-ink-3 active:bg-panel'
            }`}
          >
            <item.icon aria-hidden size={18} strokeWidth={1.75} />
            <span data-bar-label={item.short} className={BAR_LABEL}>{item.short}</span>
          </Link>
        ))}
        <AskTab place="bar" pathname={pathname} pageFigures={pageFigures} look={`${BAR_ITEM} transition active:bg-panel`} word={BAR_LABEL} />
        <button
          type="button"
          data-tour="explore"
          data-count="explore-open"
          disabled={!onExplore}
          onClick={onExplore}
          aria-haspopup="dialog"
          aria-expanded={exploreOpen}
          className={`${BAR_ITEM} transition ${
            exploreLit ? 'font-semibold text-blue-info' : 'text-ink-3 active:bg-panel'
          }`}
        >
          <LayoutGrid aria-hidden size={18} strokeWidth={1.75} />
          <span data-bar-label={bar.exploreName} className={BAR_LABEL}>{bar.exploreName}</span>
        </button>
      </div>
    </nav>
  );
}
