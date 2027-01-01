'use client';

import { ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { ICON } from '@/components/ScreenKit';

/** One jump: its word, and the marks (`data-jump`) it goes to, first choice first. */
export interface Jump {
  name: string;
  to: string[];
}

/**
 * The first place that is on the page and has something in it. A card that a phone and a laptop draw in different places
 * is on the page twice with one copy hidden, and a card with nothing to say draws nothing: neither is a place to land.
 */
export function placeFor(to: readonly string[], page: ParentNode = document): HTMLElement | null {
  for (const mark of to) {
    for (const place of page.querySelectorAll<HTMLElement>(`[data-jump="${mark}"]`)) {
      if (place.getBoundingClientRect().height > 0) return place;
    }
  }
  return null;
}

/**
 * The stock page's one row of jumps (v4-13), under the name, which stays under the top bar while the page scrolls.
 *
 * Its parent must be as tall as the page's cards, and not a grid: a sticky grid item stays inside its own cell.
 * They are buttons, so no jump is a step in the browser's history and Back still leaves the page at once.
 * The keyboard goes with the reader: the next Tab starts from the card that was jumped to.
 *
 * At a larger text size the words run past the edge. An arrow at the right says so until the last word is in view.
 */
export function JumpRow({ jumps }: { jumps: Jump[] }) {
  const row = useRef<HTMLUListElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const words = row.current;
    if (!words) return;
    const look = () => setMore(words.scrollWidth - words.clientWidth - words.scrollLeft > 4);
    look();
    words.addEventListener('scroll', look, { passive: true });
    // The row's own width, and each word's: a new text size changes only the words.
    const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(look);
    for (const one of [words, ...words.children]) sizes?.observe(one);
    return () => {
      words.removeEventListener('scroll', look);
      sizes?.disconnect();
    };
  }, [jumps.length]);
  const go = (to: string[]) => {
    const place = placeFor(to);
    if (!place) return;
    place.tabIndex = -1;
    place.focus({ preventScroll: true });
    // No behaviour named: it slides or not as the reader's own setting asks (globals.css).
    place.scrollIntoView({ block: 'start' });
  };
  return (
    // Edge to edge, so cards pass under it whole. All six words fit a 320px phone with 4px at each end. The top bar is 64px on a phone and 60px from 640px up (bar-row.ts).
    <nav
      aria-label="On this page"
      data-testid="ticker-jumps"
      className="sticky top-[calc(64px+env(safe-area-inset-top))] z-[15] -mx-[16px] border-b border-line bg-ground sm:top-[calc(60px+env(safe-area-inset-top))] md:-mx-[24px]"
    >
      <ul ref={row} className="no-scrollbar flex scroll-pr-[44px] justify-between overflow-x-auto px-[4px] [html[data-larger-text]_&]:gap-[12px] min-[360px]:px-[8px] sm:justify-start sm:gap-[8px] md:px-[12px]">
        {jumps.map(({ name, to }) => (
          <li key={name} className="shrink-0">
            <button type="button" onClick={() => go(to)} className="min-h-11 min-w-11 px-[4px] text-sub font-semibold text-blue-info hover:text-ink focus-visible:-outline-offset-2 sm:px-[12px]">
              {name}
            </button>
          </li>
        ))}
      </ul>
      {more ? (
        <span aria-hidden data-more-words className="pointer-events-none absolute inset-y-0 right-0 flex w-[44px] items-center justify-end bg-gradient-to-l from-ground from-60% to-transparent pr-[8px] text-ink-2">
          <ChevronRight size={ICON.small} strokeWidth={ICON.stroke} />
        </span>
      ) : null}
    </nav>
  );
}
