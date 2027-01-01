// @vitest-environment jsdom
/**
 * One search (v4-03): the box at the top of every page finds companies, the pages the words name, and hands a question
 * to Ask. A typed question used to open a stock page that does not exist.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const at = vi.hoisted(() => ({ path: '/', account: false, found: [] as Array<{ symbol: string; name: string }>, lookedUp: [] as string[] }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => at.path, useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => at.account, createSupabaseBrowserClient: () => null }));
vi.mock('@/lib/use-universe-search', () => ({
  useUniverseSearch: (query: string) => {
    at.lookedUp.push(query);
    return at.found;
  },
}));
vi.mock('@/lib/twin/capture', () => ({ captureInteraction: vi.fn() }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
vi.mock('@/components/SuggestionNote', () => ({ SuggestionNote: () => null }));
vi.mock('@/components/DualLauncher', () => ({ DualLauncher: () => null }));
vi.mock('@/components/RatingPrompt', () => ({ RatingPrompt: () => null }));
vi.mock('@/components/simple/ViewModeToggle', () => ({ ViewModeToggle: () => null }));

import { AppShellClient } from '@/components/AppShellClient';
import { matchesPage } from '@/components/ExploreMenu';
import { TickerQuickSearch } from '@/components/TickerQuickSearch';
import { ASK_HERE_EVENT, OPEN_LAUNCHER_EVENT } from '@/lib/launcher-events';
import { GOAL_PAGE, menuPageAt, menuPages, pagesFor, searchPages } from '@/lib/nav-pages';
import type { DashboardData } from '@/types/scanner';

const PAGES = searchPages(true);
const hrefs = (words: string, pages = PAGES) => pagesFor(pages, words).map((page) => page.href);

beforeEach(() => {
  Object.assign(at, { path: '/', account: false, found: [], lookedUp: [] });
  push.mockReset();
  const store = new Map<string, string>();
  Element.prototype.scrollIntoView = vi.fn();
  HTMLElement.prototype.checkVisibility = () => true;
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) },
  });
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the pages a search offers', () => {
  it('finds a page by the words people type for what is on it', () => {
    expect(hrefs('dividends')).toEqual(['/portfolio', '/calculators']);
    expect(hrefs('earnings')).toEqual(['/calendar']);
    expect(hrefs('backtest')).toEqual(['/strategy-lab']);
  });

  it('puts a page named by the words before one that only had that name', () => {
    // "Charts" opens with the words; the old names and the search words follow.
    expect(hrefs('chart')[0]).toBe('/charts');
    expect(hrefs('trade log')).toEqual(['/trades']);
  });

  it('matches from the start of a word only, and from three letters', () => {
    expect(hrefs('log')).toContain('/trades');
    expect(hrefs('rade')).toEqual([]);
    expect(hrefs('ca')).toEqual([]);
    expect(hrefs('cal')).toEqual(['/calendar', '/calculators', '/education/ways/calls']);
  });

  it('offers three at most, in menu order', () => {
    expect(hrefs('trade')).toEqual(['/plan', '/trades', '/twin']);
  });

  it('never offers live trading, which is switched off, and has no goal page on Solo', () => {
    expect(PAGES.some((page) => page.href === '/trading')).toBe(false);
    expect(hrefs('live trading')).toEqual([]);
    expect(hrefs('set a goal')).toEqual([GOAL_PAGE]);
    expect(hrefs('set a goal', searchPages(true, true))).toEqual([]);
  });

  it('reaches the pages kept off the menu by name', () => {
    expect(hrefs('settings')).toEqual(['/settings']);
    expect(hrefs('appearance')).toEqual(['/account/appearance']);
  });

  it('finds a page by the name it has on the bar, typed whole', () => {
    // "IPOs" and "Funds" are on the bar: typed, they found no page, and Return made a symbol of them.
    expect(hrefs('ipos')).toEqual(['/ipos']);
    // The ETFs guide is about funds too, and comes after the page with that name on the bar.
    expect(hrefs('funds')).toEqual(['/investors', '/education/ways/etfs']);
    expect(hrefs('simulate')).toEqual(['/simulation']);
    expect(hrefs('SmCaps')).toEqual(['/small-caps']);
    // Whole only: half a bar name is not a page.
    expect(hrefs('smcap')).toEqual([]);
  });
});

describe('Market mood in Explore', () => {
  it('is in Research, and is found by its name and by the words people type for it', () => {
    expect(menuPages(false).find((page) => page.href === '/world/mood')).toMatchObject({ label: 'Market mood', bucket: 'research' });
    expect(hrefs('mood')).toEqual(['/world/mood']);
    expect(hrefs('fear')).toEqual(['/world/mood']);
  });

  it('is the one page marked as open there, and The world today is on its own pages', () => {
    const open = (path: string) => menuPageAt(menuPages(false), path);
    expect(open('/world/mood')).toBe('/world/mood');
    expect(open('/world')).toBe('/world');
    expect(open('/world/links')).toBe('/world');
    expect(open('/')).toBe('/');
    expect(open('/nowhere')).toBeUndefined();
  });
});

describe('Linked holdings in Explore', () => {
  const desk = (solo: boolean) => menuPages(false, solo).filter((page) => page.bucket === 'desk').map((page) => page.href);

  it("fills Your desk's last tile, and leaves no gap on Solo, where a search still finds it", () => {
    expect(desk(false)).toHaveLength(8);
    expect(desk(false).at(-1)).toBe('/portfolio/linked');
    expect(desk(true)).toHaveLength(6);
    expect(hrefs('holdings')).toEqual(['/portfolio', '/portfolio/linked']);
    expect(hrefs('linked', searchPages(true, true))).toEqual(['/portfolio/linked']);
  });

  it('is marked as open on its own pages, and Portfolio on the rest', () => {
    expect(menuPageAt(menuPages(false), '/portfolio/linked/tsmc-to-apple')).toBe('/portfolio/linked');
    expect(menuPageAt(menuPages(false), '/portfolio/sold')).toBe('/portfolio');
  });
});

describe("Explore's own search", () => {
  const found = (words: string) => menuPages(true).filter((page) => matchesPage(page, words)).map((page) => page.href);

  it('finds a page by the same words', () => {
    expect(found('dividends')).toEqual(['/portfolio', '/calculators']);
  });

  it('finds no more pages than before for a name or an old name', () => {
    expect(found('radar')).toEqual(['/radar', '/themes', '/investors', '/ipos']);
    expect(found('settings')).toEqual([]);
  });
});

describe('the box at the top of every page', () => {
  const asked = vi.fn();
  const box = () => screen.getByLabelText<HTMLInputElement>('Search a ticker');
  const type = (words: string, wired = true) => {
    asked.mockReset();
    render(wired ? <TickerQuickSearch pages={PAGES} onAsk={asked} /> : <TickerQuickSearch />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: words } });
  };
  const askRow = () => document.querySelector<HTMLElement>('[data-search-ask]');
  const pageRows = () => [...document.querySelectorAll<HTMLElement>('[data-search-pages] button')];
  const companyRows = () => [...document.querySelectorAll<HTMLElement>('button')].filter((row) => !row.closest('[data-search-pages]') && !row.matches('[data-search-ask], [data-goal-page]'));
  const six = (name: (n: number) => string) => Array.from({ length: 6 }, (_, n) => ({ symbol: `C${n}`, name: name(n) }));

  it('keeps the words as they were typed, and still looks a company up in capitals', () => {
    at.found = [{ symbol: 'NVDA', name: 'Nvidia' }];
    type('nvda');
    expect(box().value).toBe('nvda');
    expect(at.lookedUp.at(-1)).toBe('NVDA');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/NVDA');
  });

  it('lists the pages the words name under the companies, and a press opens one', () => {
    at.found = [{ symbol: 'CAL', name: 'Caleres' }];
    type('cal');
    expect(pageRows().map((row) => row.textContent)).toEqual(['Calendar', 'Calculators', 'Calls']);
    expect(document.querySelector('[data-search-pages]')!.textContent).toContain('Pages');
    fireEvent.mouseDown(pageRows()[1]);
    expect(push).toHaveBeenCalledWith('/calculators');
    expect(box().value).toBe('');
  });

  it('walks the companies, then the pages, with the arrow keys', () => {
    at.found = [{ symbol: 'CAL', name: 'Caleres' }];
    type('cal');
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/calendar');
  });

  it('offers Ask for a question, in the words as typed, and does not look them up as a company', () => {
    type('What small companies stand out today?');
    expect(askRow()!.textContent).toContain('Ask Lyra: What small companies stand out today?');
    expect(askRow()!.textContent).toContain('Answers in Ask');
    expect(at.lookedUp.at(-1)).toBe('');
    fireEvent.mouseDown(askRow()!);
    expect(asked).toHaveBeenCalledWith('What small companies stand out today?');
    expect(push).not.toHaveBeenCalled();
    expect(box().value).toBe('');
  });

  it.each(['how is my book doing', 'Should I trim?', 'tell me about small caps today please'])('asks "%s" on Return, and opens no stock page', (words) => {
    type(words);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(asked).toHaveBeenCalledWith(words);
    expect(push).not.toHaveBeenCalled();
  });

  it('reaches the Ask row with the arrow keys, after the pages', () => {
    // "How you trade" is a page, and the words read as a question: the page, then Ask.
    type('how you trade');
    expect(pageRows().map((row) => row.textContent)).toEqual(['How you trade']);
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(asked).toHaveBeenCalledWith('how you trade');
  });

  it('opens the page on Return when the words name one and no company', () => {
    type('how you trade');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/twin');
    expect(asked).not.toHaveBeenCalled();
  });

  it.each([['charts', '/charts'], ['dividends', '/portfolio'], ['Trade Log', '/trades']])('opens the page for "%s" on Return', (words, href) => {
    type(words);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith(href);
  });

  it.each([
    ['holdings', '/portfolio', [{ symbol: 'ARM', name: 'Arm Holdings' }, { symbol: 'BILL', name: 'BILL Holdings' }]],
    ['tech', '/smart-money', [{ symbol: 'TTEK', name: 'Tetra Tech' }]],
  ])('opens the page "%s" finds on Return, and makes no symbol of words a company name only holds', (words, href, companies) => {
    at.found = companies;
    type(words);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push.mock.calls).toEqual([[href]]);
  });

  it.each([
    ['cal', '/tickers/CAL', [{ symbol: 'CALX', name: 'Calix' }, { symbol: 'CAL', name: 'Caleres' }]],
    ['$cal', '/tickers/CAL', [{ symbol: 'CAL', name: 'Caleres' }]],
    ['palo', '/tickers/PANW', [{ symbol: 'PANW', name: 'Palo Alto Networks' }]],
    ['arm holdings', '/tickers/ARM', [{ symbol: 'ARM', name: 'Arm Holdings' }]],
  ])('still opens the company "%s" means on Return, before any page', (words, href, companies) => {
    at.found = companies;
    type(words);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push.mock.calls).toEqual([[href]]);
  });

  it('opens the first company listed when the words sit inside its name and find nothing else', () => {
    at.found = [{ symbol: 'AMD', name: 'Advanced Micro Devices' }];
    type('micro devices', false);
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push.mock.calls).toEqual([['/tickers/AMD']]);
  });

  it('lists three companies when pages are listed under them, and six when none is', () => {
    at.found = six((n) => `Calm Company ${n}`);
    type('cal');
    expect(companyRows()).toHaveLength(3);
    expect(pageRows()).toHaveLength(3);
    // The arrow keys walk what is listed: the fourth row is the first page.
    for (let press = 0; press < 4; press += 1) fireEvent.keyDown(box(), { key: 'ArrowDown' });
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/calendar');
    cleanup();
    at.found = six((n) => `Nvid Company ${n}`);
    type('nvid');
    expect(pageRows()).toEqual([]);
    expect(companyRows()).toHaveLength(6);
  });

  it('still opens a symbol Lyra does not scan, with Ask offered under it', () => {
    type('zzzz');
    expect(askRow()!.textContent).toContain('Ask Lyra: zzzz');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/ZZZZ');
    expect(asked).not.toHaveBeenCalled();
  });

  it('offers no Ask row for a company this page knows, or for two letters', () => {
    at.found = [{ symbol: 'NVDA', name: 'Nvidia' }];
    type('nvda');
    expect(askRow()).toBeNull();
    cleanup();
    at.found = [];
    type('zz');
    expect(askRow()).toBeNull();
  });

  it('keeps Set a goal as its one row, with no second copy among the pages and no Ask row', () => {
    at.account = true;
    type('goal');
    expect(document.querySelector('[data-goal-page]')).not.toBeNull();
    expect(pageRows()).toEqual([]);
    expect(askRow()).toBeNull();
  });

  it('finds companies alone where it is given no pages and no Ask, as on the error screens', () => {
    type('how is my book', false);
    expect(askRow()).toBeNull();
    expect(pageRows()).toEqual([]);
    expect(at.lookedUp.at(-1)).toBe('HOW IS MY BOOK');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/HOW IS MY BOOK');
  });
});

describe('in the app', () => {
  const data = { generatedFrom: 'sample', latestRun: { finishedAt: null, status: 'success', timeframe: '1h' } } as unknown as DashboardData;
  const shell = () => render(<AppShellClient data={data} viewMode="simple" shortNav={false}><p>page</p></AppShellClient>);
  const box = () => screen.getByLabelText<HTMLInputElement>('Search a ticker');
  const type = (words: string) => {
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: words } });
  };

  it('hands the question to Ask in a window event, named as from Search, and puts nothing in an address', () => {
    const heard: unknown[] = [];
    const listen = (event: Event) => heard.push((event as CustomEvent).detail);
    window.addEventListener(OPEN_LAUNCHER_EVENT, listen);
    shell();
    type('How is my book doing?');
    fireEvent.mouseDown(document.querySelector<HTMLElement>('[data-search-ask]')!);
    window.removeEventListener(OPEN_LAUNCHER_EVENT, listen);
    expect(heard).toEqual([{ slot: 'chat', ask: { question: 'How is my book doing?', card: 'Search' } }]);
    expect(push).not.toHaveBeenCalled();
  });

  it('opens a page kept off the menu', () => {
    shell();
    type('appearance');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/account/appearance');
  });

  it("puts a question typed on the Ask page in that page's own box, and opens no second chat and no stock page", () => {
    at.path = '/ask';
    const heard: unknown[] = [];
    const opened = vi.fn();
    const listen = (event: Event) => heard.push((event as CustomEvent).detail);
    window.addEventListener(ASK_HERE_EVENT, listen);
    window.addEventListener(OPEN_LAUNCHER_EVENT, opened);
    shell();
    // Four words or fewer used to be looked up as a company here, and Return opened a stock page for them.
    type('Is NVDA oversold?');
    expect(at.lookedUp.at(-1)).toBe('');
    fireEvent.keyDown(box(), { key: 'Enter' });
    window.removeEventListener(ASK_HERE_EVENT, listen);
    window.removeEventListener(OPEN_LAUNCHER_EVENT, opened);
    expect(heard).toEqual(['Is NVDA oversold?']);
    expect(opened).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(box().value).toBe('');
  });
});
