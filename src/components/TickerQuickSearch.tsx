'use client';
import { TAP } from '@/lib/tap';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { Flag, Search } from 'lucide-react';
import { SuggestionNote } from '@/components/SuggestionNote';
import { useUniverseSearch } from '@/lib/use-universe-search';
import { captureInteraction } from '@/lib/twin/capture';
import { TickerLogo } from '@/components/TickerLogo';
import { GOAL_PAGE } from '@/lib/nav-pages';
import { isSupabaseConfigured } from '@/lib/supabase/client';

/**
 * The hint has to fit the box (audit V4-012: it was cut to "Search a" at 375). Below Tailwind's
 * `sm` the header has room for two words; on the narrowest phones, for one.
 */
const PHONE = '(max-width: 639px)';
const NARROW = '(max-width: 359px)';
const LAPTOP = '(min-width: 1024px)';
type Room = 'narrow' | 'phone' | 'wide' | 'laptop';
/** "goal", "my goal", "set a goal": someone looking for where a goal is set, not for a share called GOAL. */
const GOAL_WORDS = /^(?:SET\s+)?(?:(?:A|MY|YOUR)\s+)?GOALS?$/;
const HINT = { narrow: 'Search', phone: 'Search ticker', wide: 'Search a ticker - e.g. NVDA' };
function onRoomChange(notify: () => void) {
  const queries = [PHONE, NARROW, LAPTOP].map((query) => window.matchMedia?.(query));
  queries.forEach((query) => query?.addEventListener('change', notify));
  return () => queries.forEach((query) => query?.removeEventListener('change', notify));
}
const room = (): Room =>
  window.matchMedia?.(NARROW).matches ? 'narrow' : window.matchMedia?.(PHONE).matches ? 'phone' : window.matchMedia?.(LAPTOP).matches ? 'laptop' : 'wide';

/** A stock was asked for here, and its page has not arrived yet. Each page draws its own search box, so this outlives one. */
let landing = false;
/** Puts the keyboard on the page's own content, past the bar, unless something there has it. The page stays where it is. */
const landOnPage = () => {
  if (document.activeElement === document.body) document.getElementById('main')?.focus({ preventScroll: true });
};

/**
 * Header ticker quick-search - a REAL control, not the old decorative "Search: NVDA" label
 * that looked interactive and did nothing (the 2026-07-27 audit V3 fix). Type a ticker, pick a
 * match, land on its detail page. Suggestions come from the scanned universe so the obvious
 * pick is one tap; an off-universe symbol still routes (the ticker page owns the honest
 * "not scanned yet" state rather than a bare 404).
 */
export function TickerQuickSearch({ daily = false }: { daily?: boolean } = {}) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  // The server renders the desktop hint; a phone swaps to its own as it hydrates.
  const size = useSyncExternalStore<Room>(onRoomChange, room, () => 'wide');
  const hint = size === 'laptop' ? (daily ? HINT.phone : HINT.wide) : HINT[size];

  // The page a search opened has arrived. The box that was typed in went with the last page, and the keyboard's place
  // with it: it goes to the stock.
  useEffect(() => {
    if (!landing) return;
    landing = false;
    landOnPage();
  }, []);

  const query = value.trim();
  const suggestions = useUniverseSearch(query, 6);
  const showSuggestions = focused && query.length > 0 && suggestions.length > 0;
  // Solo keeps no goal, so it has no page to offer.
  const goalPage = GOAL_WORDS.test(query) && isSupabaseConfigured();
  const showList = showSuggestions || (focused && goalPage);
  // Return opens Set a goal, unless what was typed is exactly a listed share's own symbol.
  const goalOnReturn = goalPage && !suggestions.some((stock) => stock.symbol === query);

  function openGoal() {
    setValue('');
    setFocused(false);
    setActiveIdx(-1);
    inputRef.current?.blur();
    router.push(GOAL_PAGE);
  }

  /** Return on "PALO" means Palo Alto Networks, not a ticker called PALO. */
  function typedPick(text: string): string {
    const [first] = suggestions;
    const named = first && text.length >= 3 && first.name.toUpperCase().startsWith(text.toUpperCase());
    return named ? first.symbol : text;
  }

  function go(symbol: string) {
    const clean = symbol
      .trim()
      .toUpperCase()
      .replace(/^\$/, '')
      .replace(/^ASX:(.+)$/i, (_, code: string) => `${code.replace(/\.(AX|ASX)$/i, '')}.AX`)
      .replace(/\.ASX$/i, '.AX')
      .replace(/\.(US|NYSE|NASDAQ)$/i, '');
    if (!clean) return;
    setValue('');
    setFocused(false);
    setActiveIdx(-1);
    inputRef.current?.blur();
    captureInteraction({ eventType: 'ticker_search', entityType: 'ticker', entityId: clean });
    const address = `/tickers/${clean}`;
    // Already on it: no new page is coming.
    if (window.location.pathname === address) landOnPage();
    else landing = true;
    router.push(address);
  }

  // Never squeezed to nothing: at 768 the header left this 1px wide (row 641).
  return (
    <div className={`relative flex min-w-0 flex-1 items-center sm:min-w-[8rem] md:min-w-[10rem] ${daily ? 'lg:max-w-[380px]' : 'lg:max-w-[560px]'}`}>
      {/* A label, so a press on the icon or the padding lands in the field: the whole box is the target. */}
      <label className="flex h-11 w-full cursor-text items-center gap-[8px] rounded-control border border-line-strong bg-panel px-[12px] transition-all focus-within:border-blue-focus focus-within:ring-1 focus-within:ring-blue-focus">
        <Search aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />
        <input
          ref={inputRef}
          type="text"
          inputMode="search"
          autoComplete="off"
          aria-label="Search a ticker"
          placeholder={hint}
          value={value}
          onChange={(e) => {
            setValue(e.target.value.toUpperCase());
            setActiveIdx(-1);
          }}
          onFocus={() => setFocused(true)}
          onBlur={() =>
            // A press on the box's own padding leaves the field and comes straight back: keep the list up for that.
            window.setTimeout(() => {
              if (document.activeElement !== inputRef.current) setFocused(false);
            }, 150)
          }
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown' && showSuggestions) {
              e.preventDefault();
              setActiveIdx((i) => Math.min(i + 1, suggestions.length - 1));
            } else if (e.key === 'ArrowUp' && showSuggestions) {
              e.preventDefault();
              setActiveIdx((i) => Math.max(i - 1, -1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (showSuggestions && activeIdx >= 0) go(suggestions[activeIdx].symbol);
              else if (goalOnReturn) openGoal();
              else if (query.length > 0) go(typedPick(query));
            } else if (e.key === 'Escape') {
              setFocused(false);
              inputRef.current?.blur();
            }
          }}
          className={`min-w-0 flex-1 bg-transparent text-body text-ink-title outline-none placeholder:text-ink-3 ${TAP}`}
        />
      </label>

      {showList && (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 overflow-hidden rounded-panel border border-line-strong bg-well shadow-[0_10px_30px_rgba(0,0,0,0.8)]">
          {goalPage ? (
            <button
              type="button"
              tabIndex={-1}
              data-goal-page
              onMouseDown={(e) => {
                e.preventDefault();
                openGoal();
              }}
              className="flex min-h-[44px] w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors hover:bg-panel"
            >
              <Flag aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />
              {/* The words under the name, whole: beside it they were cut on every phone. */}
              <span className="grid min-w-0 flex-1 gap-[2px]">
                <span className="text-[12px] font-bold text-ink">Set a goal</span>
                <span data-goal-page-words className="text-xs text-ink-3">An amount to reach, and by when</span>
              </span>
            </button>
          ) : null}
          {suggestions.map((s, i) => (
            <button
              key={s.symbol}
              type="button"
              // The arrow keys and Return choose. Tab goes on: the list closes as the box is left, and took the keyboard with it.
              tabIndex={-1}
              onMouseDown={(e) => {
                e.preventDefault();
                go(s.symbol);
              }}
              onMouseEnter={() => setActiveIdx(i)}
              className={`flex min-h-[44px] w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors ${
                i === activeIdx ? 'bg-blue-tint' : 'hover:bg-panel'
              }`}
            >
              <TickerLogo symbol={s.symbol} companyName={s.name} size={20} />
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="font-mono text-[12px] font-bold text-ink">{s.symbol}</span>
                <span className="truncate text-xs text-ink-3">{s.name}</span>
                <SuggestionNote stock={s} />
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
