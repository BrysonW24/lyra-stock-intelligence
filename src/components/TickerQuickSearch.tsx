'use client';
import { TAP } from '@/lib/tap';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronRight, Flag, Search, Sparkles } from 'lucide-react';
import type { ExploreItem } from '@/components/ExploreMenu';
import { SuggestionNote } from '@/components/SuggestionNote';
import { useUniverseSearch } from '@/lib/use-universe-search';
import { searchUniverse } from '@/lib/universe';
import { captureInteraction } from '@/lib/twin/capture';
import { TickerLogo } from '@/components/TickerLogo';
import { GOAL_PAGE, pagesFor } from '@/lib/nav-pages';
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
/** Words typed as a question: they end in a question mark, or open with a word that asks and go on. */
const ASKS = /^(?:what|why|how|which|who|when|where|is|are|should|can|could|does|do|did|will|would|tell|show|explain|compare|summari[sz]e)\s+\S/i;
const readsAsQuestion = (text: string) => /\?$/.test(text) || ASKS.test(text);
/** One word that could be a share's symbol: "nvda", "$amd", "cba.ax", "asx:cba". Its page says so if Lyra does not scan it. */
const SYMBOL_SHAPE = /^\$?[a-z0-9]{1,6}(?:[.:][a-z0-9]{1,6})?$/i;
/** The longest run of words still looked up as a company's name. */
const NAME_WORDS = 4;
/** The most companies listed, and the most when pages are listed under them. */
const COMPANIES = 6;
const COMPANIES_WITH_PAGES = 3;
const ROW = 'flex min-h-[44px] w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors';
function onRoomChange(notify: () => void) {
  const queries = [PHONE, NARROW, LAPTOP].map((query) => window.matchMedia?.(query));
  queries.forEach((query) => query?.addEventListener('change', notify));
  return () => queries.forEach((query) => query?.removeEventListener('change', notify));
}
const room = (): Room =>
  window.matchMedia?.(NARROW).matches ? 'narrow' : window.matchMedia?.(PHONE).matches ? 'phone' : window.matchMedia?.(LAPTOP).matches ? 'laptop' : 'wide';

/** A stock or a page was asked for here, and it has not arrived yet. Each page draws its own search box, so this outlives one. */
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
 *
 * One search (v4-03): given `pages`, the list also offers the pages the words name, under the companies. Given
 * `onAsk`, it ends in one "Ask Lyra" row when the words read as a question or name no company this page knows, and
 * Return on a question asks it: it used to open a stock page that does not exist. Without either, the box finds
 * companies alone, as it does on the error screens.
 *
 * Return never makes a symbol out of words a company's name merely holds: "holdings" lists Arm Holdings and opens
 * Portfolio, which those words find, where it used to open a page for a share called HOLDINGS.
 */
export function TickerQuickSearch({ daily = false, pages, onAsk }: {
  daily?: boolean;
  /** The pages a search can open, in menu order. */
  pages?: readonly ExploreItem[];
  /** Hands the typed words to Ask. They travel in this page's memory, never in an address. */
  onAsk?: (words: string) => void;
} = {}) {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIdx, setActiveIdx] = useState(-1);
  const inputRef = useRef<HTMLInputElement>(null);
  // The server renders the desktop hint; a phone swaps to its own as it hydrates.
  const size = useSyncExternalStore<Room>(onRoomChange, room, () => 'wide');
  const hint = size === 'laptop' ? (daily ? HINT.phone : HINT.wide) : HINT[size];

  // The page a search opened has arrived. The box that was typed in went with the last page, and the keyboard's place
  // with it: it goes to the stock, or to the page the words named.
  useEffect(() => {
    if (!landing) return;
    landing = false;
    landOnPage();
  }, []);

  // The box keeps the words as they were typed, so a question reads as one. A symbol is matched in capitals.
  const typed = value.trim();
  const query = typed.toUpperCase();
  const question = Boolean(onAsk) && readsAsQuestion(typed);
  // A question, or a long run of words, is no company's name: it is not looked up, and so never sent to the server.
  const named = question || typed.split(/\s+/).length > NAME_WORDS ? '' : query;
  const listed = useUniverseSearch(named, COMPANIES);
  // Solo keeps no goal, so it has no page to offer.
  const goalPage = GOAL_WORDS.test(query) && isSupabaseConfigured();
  // Set a goal has its own row, above.
  const found = useMemo(() => (pages ? pagesFor(pages.filter((page) => !(goalPage && page.href === GOAL_PAGE)), typed) : []), [pages, typed, goalPage]);
  // Judged by the names this page already holds, so a late answer from the server never takes the row away.
  const knownHere = useMemo(() => named.length > 0 && searchUniverse(named.replace(/^ASX:/, '').replace(/\.ASX$/, '.AX'), 1).length > 0, [named]);
  const asking = Boolean(onAsk) && typed.length >= 3 && !goalPage && (question || !knownHere);
  // Fewer companies when pages are listed under them, so a phone's keyboard does not cover the last rows.
  const suggestions = found.length > 0 ? listed.slice(0, COMPANIES_WITH_PAGES) : listed;
  // What the arrow keys walk: the companies, then the pages, then Ask.
  const rows = suggestions.length + found.length + (asking ? 1 : 0);
  const showList = focused && query.length > 0 && (rows > 0 || goalPage);
  // Return opens Set a goal, unless what was typed is exactly a listed share's own symbol.
  const goalOnReturn = goalPage && !listed.some((stock) => stock.symbol === query);

  /** The box empties and gives up the keyboard: what was asked for is on its way. */
  function leave() {
    setValue('');
    setFocused(false);
    setActiveIdx(-1);
    inputRef.current?.blur();
  }

  function openGoal() {
    leave();
    router.push(GOAL_PAGE);
  }

  /** Opens a page from the box. The keyboard's place goes to that page as it arrives. */
  function arrive(address: string) {
    // Already on it: no new page is coming.
    if (window.location.pathname === address) landOnPage();
    else landing = true;
    router.push(address);
  }

  function openPage(href: string) {
    leave();
    arrive(href);
  }

  function ask() {
    leave();
    onAsk?.(typed);
  }

  /** The row the arrow keys are on: a company, then a page, then Ask. */
  function pick(at: number) {
    if (at < suggestions.length) go(suggestions[at].symbol);
    else if (at < suggestions.length + found.length) openPage(found[at - suggestions.length].href);
    else ask();
  }

  /**
   * Return with no row chosen. A company the words mean comes first. Then a page the words name outright ("charts"),
   * then the first page found, then one word shaped like a symbol, which opens that symbol's page as it always has,
   * then Ask. Last, the first company listed: words that only sit inside its name are no symbol of their own.
   */
  function onReturn() {
    const words = typed.toLowerCase();
    const company = typedCompany();
    const outright = found.find((page) => [page.label, page.short, page.was].some((name) => name?.toLowerCase() === words));
    if (goalOnReturn) openGoal();
    else if (company) go(company);
    else if (outright) openPage(outright.href);
    else if (found.length > 0) openPage(found[0].href);
    else if (!question && SYMBOL_SHAPE.test(typed)) go(query);
    else if (asking) ask();
    else go(listed[0]?.symbol ?? query);
  }

  /**
   * The company the words mean: the listed share whose symbol they are, or the first whose name they open, so "PALO"
   * is Palo Alto Networks and not a ticker called PALO. A name that only holds the words is not meant by them.
   */
  function typedCompany(): string | null {
    const symbol = query.replace(/^\$/, '');
    const own = listed.find((stock) => stock.symbol === symbol);
    if (own) return own.symbol;
    return (query.length >= 3 && listed.find((stock) => stock.name.toUpperCase().startsWith(query))?.symbol) || null;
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
    leave();
    captureInteraction({ eventType: 'ticker_search', entityType: 'ticker', entityId: clean });
    arrive(`/tickers/${clean}`);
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
            setValue(e.target.value);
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
            if (e.key === 'ArrowDown' && showList && rows > 0) {
              e.preventDefault();
              setActiveIdx((i) => Math.min(i + 1, rows - 1));
            } else if (e.key === 'ArrowUp' && showList && rows > 0) {
              e.preventDefault();
              setActiveIdx((i) => Math.max(i - 1, -1));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              if (showList && activeIdx >= 0 && activeIdx < rows) pick(activeIdx);
              else if (query.length > 0) onReturn();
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
              className={`${ROW} hover:bg-panel`}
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
              className={`${ROW} ${i === activeIdx ? 'bg-blue-tint' : 'hover:bg-panel'}`}
            >
              <TickerLogo symbol={s.symbol} companyName={s.name} size={20} />
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <span className="font-mono text-[12px] font-bold text-ink">{s.symbol}</span>
                <span className="truncate text-xs text-ink-3">{s.name}</span>
                <SuggestionNote stock={s} />
              </div>
            </button>
          ))}
          {found.length > 0 ? (
            <div data-search-pages className={suggestions.length > 0 || goalPage ? 'border-t border-line' : ''}>
              <p className="px-2.5 pb-[2px] pt-[8px] text-xs text-ink-3">Pages</p>
              {found.map((page, i) => {
                const at = suggestions.length + i;
                const Icon = page.icon;
                return (
                  <button
                    key={page.href}
                    type="button"
                    tabIndex={-1}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      openPage(page.href);
                    }}
                    onMouseEnter={() => setActiveIdx(at)}
                    className={`${ROW} ${at === activeIdx ? 'bg-blue-tint' : 'hover:bg-panel'}`}
                  >
                    <Icon aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />
                    <span className="min-w-0 flex-1 truncate text-[12px] font-bold text-ink">{page.label}</span>
                  </button>
                );
              })}
            </div>
          ) : null}
          {asking ? (
            <button
              type="button"
              tabIndex={-1}
              data-search-ask
              onMouseDown={(e) => {
                e.preventDefault();
                ask();
              }}
              onMouseEnter={() => setActiveIdx(rows - 1)}
              className={`${ROW} ${rows > 1 || goalPage ? 'border-t border-line' : ''} ${activeIdx === rows - 1 ? 'bg-blue-tint' : 'hover:bg-panel'}`}
            >
              <Sparkles aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />
              {/* The reader's own words, on two lines at most: Ask answers them as they were typed. */}
              <span className="grid min-w-0 flex-1 gap-[2px]">
                <span className="line-clamp-2 break-words text-[12px] font-bold text-ink">Ask Lyra: {typed}</span>
                <span className="text-xs text-ink-3">Answers in Ask</span>
              </span>
              <ChevronRight aria-hidden size={16} strokeWidth={1.75} className="shrink-0 text-ink-3" />
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}
