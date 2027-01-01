// @vitest-environment jsdom
/**
 * "Set a goal" is found (first-goal-v3.html): in Explore under Your desk, by Explore's search, and by the box at the top
 * of every page, where "goal" used to open a share called GOAL. Solo keeps no goal, so it offers no such page.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const at = vi.hoisted(() => ({ solo: false, found: [] as Array<{ symbol: string; name: string }> }));
const push = vi.fn();
vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push, refresh: vi.fn() }) }));
vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => !at.solo, createSupabaseBrowserClient: () => null }));
vi.mock('@/lib/use-universe-search', () => ({ useUniverseSearch: () => at.found }));
vi.mock('@/lib/twin/capture', () => ({ captureInteraction: vi.fn() }));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));
vi.mock('@/components/SuggestionNote', () => ({ SuggestionNote: () => null }));

import { ExploreMenu } from '@/components/ExploreMenu';
import { TickerQuickSearch } from '@/components/TickerQuickSearch';
import { GOAL_PAGE, menuGroups, menuPages, NAV_BUCKETS } from '@/lib/nav-pages';

beforeEach(() => {
  Object.assign(at, { solo: false, found: [] });
  push.mockReset();
  window.matchMedia = ((query: string) => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
});
afterEach(cleanup);

describe('Explore', () => {
  const menu = (solo = false) => render(<ExploreMenu items={menuPages(true, solo)} buckets={NAV_BUCKETS} isActive={() => false} pinned={[]} onNavigate={() => {}} onFeedback={() => {}} />);
  const desk = () => [...document.querySelectorAll('section[aria-label="Your desk"] a[href]')].map((link) => link.getAttribute('href'));

  it('lists Set a goal under Your desk', () => {
    menu();
    expect(desk()).toEqual(['/', '/portfolio', '/watchlist', '/plan', '/trades', '/twin', '/goal/set', '/portfolio/linked']);
    const page = document.querySelector('section[aria-label="Your desk"] a[href="/goal/set"]')!;
    expect(page.textContent).toBe('Set a goal');
  });

  it.each(['goal', 'Goal', 'set a goal', 'amount'])('finds it by a search for "%s"', (words) => {
    menu();
    fireEvent.change(screen.getByLabelText('Search pages'), { target: { value: words } });
    const found = [...document.querySelectorAll('[aria-label="Search results"] a[href]')].map((link) => link.getAttribute('href'));
    expect(found).toContain('/goal/set');
  });

  it('has no goal page on Solo, in the menu or in its count', () => {
    menu(true);
    expect(desk()).toEqual(['/', '/portfolio', '/watchlist', '/plan', '/trades', '/twin']);
    fireEvent.change(screen.getByLabelText('Search pages'), { target: { value: 'goal' } });
    expect(document.querySelector('a[href="/goal/set"]')).toBeNull();
    expect(menuPages(true).length - menuPages(true, true).length).toBe(2);
    expect(menuPages(true, true).some((page) => page.href === GOAL_PAGE)).toBe(false);
  });

  it('is counted once among the tools the landing page lists', () => {
    const desks = menuGroups(true).find((group) => group.id === 'desk')!;
    expect(desks.items.filter((page) => page.href === GOAL_PAGE)).toHaveLength(1);
  });
});

describe('the box at the top of every page', () => {
  const box = () => screen.getByLabelText('Search a ticker');
  const type = (words: string) => {
    render(<TickerQuickSearch />);
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: words } });
  };
  const offer = () => document.querySelector<HTMLElement>('[data-goal-page]');

  it.each(['goal', 'goals', 'my goal', 'set a goal', 'Set my goal'])('offers Set a goal for "%s", and Return opens it', (words) => {
    type(words);
    expect(offer()?.textContent).toContain('Set a goal');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/goal/set');
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('says what the page is in whole words under its name, never cut to fit beside it', () => {
    type('goal');
    const words = offer()!.querySelector<HTMLElement>('[data-goal-page-words]')!;
    expect(words.textContent).toBe('An amount to reach, and by when');
    expect(words.className).not.toContain('truncate');
    // Its own line: the name and the words are stacked, not side by side.
    expect(words.parentElement!.className).toContain('grid');
  });

  it('opens it on a press of the row', () => {
    type('goal');
    fireEvent.mouseDown(offer()!);
    expect(push).toHaveBeenCalledWith('/goal/set');
  });

  it('still opens a share whose own symbol is what was typed, with the page offered above it', () => {
    at.found = [{ symbol: 'GOAL', name: 'Goal Corp' }];
    type('goal');
    expect(offer()).not.toBeNull();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/GOAL');
  });

  it('offers no page for a ticker, or for a word that only starts like it', () => {
    for (const words of ['NVDA', 'GOA', 'GOALKEEPER']) {
      type(words);
      expect(offer()).toBeNull();
      cleanup();
    }
  });

  it('offers no page on Solo, where "goal" is read as a ticker as before', () => {
    at.solo = true;
    type('goal');
    expect(offer()).toBeNull();
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/GOAL');
  });
});

describe('the keyboard after a search', () => {
  const box = () => screen.getByLabelText('Search a ticker');
  const page = () => render(<><TickerQuickSearch /><main id="main" tabIndex={-1} /></>);
  const search = (words: string) => {
    fireEvent.focus(box());
    fireEvent.change(box(), { target: { value: words } });
  };

  it('is on the page the search opened, and stays put on the next page', () => {
    page();
    search('AMD');
    fireEvent.keyDown(box(), { key: 'Enter' });
    expect(push).toHaveBeenCalledWith('/tickers/AMD');
    cleanup();
    page();
    expect(document.activeElement).toBe(document.getElementById('main'));
    cleanup();
    page();
    expect(document.activeElement).toBe(document.body);
  });

  it('never goes into the list, which closes as the box is left', () => {
    at.found = [{ symbol: 'GOAL', name: 'Goal Corp' }];
    page();
    search('goal');
    const rows = [...document.querySelectorAll('button')];
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.tabIndex === -1)).toBe(true);
  });
});
