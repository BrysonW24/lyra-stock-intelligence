// @vitest-environment jsdom
/**
 * On Solo, which has no store, the Explore menu says before the tap which pages can show nothing real there
 * (v4-15): "Not on Solo" where the page draws only a notice, "Example" where it draws only its own marked example.
 * A copy with a store carries no tag. The second half holds six of the loaders the tags were read from, so a tag
 * cannot outlive the fact it states.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// No store, as on Solo: every loader below is asked what it gives without one.
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, createSupabaseServiceClient: () => null, getSessionUser: async () => null }));

import { ExploreMenu, ON_SOLO } from '@/components/ExploreMenu';
import { loadEmergingWinnerQueue, loadLabQueue } from '@/lib/emerging-winner/load';
import { readInsiderFeed } from '@/lib/emerging-winner/flow';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { getIposLive } from '@/lib/ipos-live';
import { menuPages, NAV_BUCKETS } from '@/lib/nav-pages';
import { readWorldToday } from '@/lib/world-today/read';

const wide = (matches: boolean) => {
  window.matchMedia = ((query: string) => ({ matches, media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
};
beforeEach(() => wide(false));
afterEach(cleanup);

const menu = (solo: boolean) =>
  render(<ExploreMenu items={menuPages(false, solo)} buckets={NAV_BUCKETS} isActive={() => false} pinned={[]} onNavigate={() => {}} onFeedback={() => {}} solo={solo} />);
/** Every tile that carries a tag: its page and the tag's word. */
const tagged = () =>
  Object.fromEntries(
    [...document.querySelectorAll('section a[href]')].flatMap((tile) => {
      const [name, tag] = [...tile.querySelectorAll('span')].filter((part) => part.children.length === 0 && part.textContent).map((part) => part.textContent);
      return tag ? [[tile.getAttribute('href'), `${name}: ${tag}`]] : [];
    }),
  );

describe('the Explore menu on Solo', () => {
  it('tags the six pages that have nothing there and the five that show only an example', () => {
    menu(true);
    expect(tagged()).toEqual({
      '/twin': 'How you trade: Not on Solo',
      '/emerging-winners': 'Rising names: Not on Solo',
      '/world': 'The world today: Not on Solo',
      '/world/mood': 'Market mood: Not on Solo',
      '/flows': 'Insiders and expansion: Not on Solo',
      '/track-record': 'Track Record: Not on Solo',
      '/ipos': 'New listings: Example',
      '/findings': 'What Lyra found: Example',
      '/intelligence': 'News that matters: Example',
      '/graph': 'Connections map: Example',
      '/models': 'AI models: Example',
    });
  });

  it('keeps each tag to one line, so a tight tile never breaks it in two', () => {
    menu(true);
    const tags = [...document.querySelectorAll('section a[href] [data-solo-tag]')];
    expect(tags.map((tag) => tag.textContent).sort()).toEqual([...Array(5).fill('Example'), ...Array(6).fill('Not on Solo')]);
    // No layout runs here, so what is held is the rule that stops the break.
    for (const tag of tags) expect(tag.className).toContain('whitespace-nowrap');
  });

  it('still opens a tagged page: the tag says what is there, it closes nothing', () => {
    menu(true);
    const tile = document.querySelector('section a[href="/track-record"]')!;
    expect(tile.tagName).toBe('A');
    expect(tile.textContent).toBe('Track RecordNot on Solo');
  });

  it('leaves every other page as it was', () => {
    menu(true);
    const plain = document.querySelector('section a[href="/radar"]')!;
    expect(plain.textContent).toBe("Today's scan");
    // Pages whose answer depends on the copy carry no tag: the public Solo site borrows its calendar from main.
    for (const href of ['/calendar', '/wire', '/smart-money']) expect(Object.keys(tagged())).not.toContain(href);
  });

  it('carries no tag on a copy with a store', () => {
    menu(false);
    expect(tagged()).toEqual({});
    expect(screen.queryByText('Not on Solo')).toBeNull();
    expect(screen.queryByText('Example')).toBeNull();
  });

  it('says the same in a search, at the end of the row', () => {
    menu(true);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pages' }), { target: { value: 'found' } });
    const row = within(screen.getByRole('region', { name: 'Search results' })).getByRole('link', { name: /What Lyra found/ });
    expect(row.getAttribute('href')).toBe('/findings');
    expect(within(row).getByText('Example')).toBeTruthy();
    cleanup();
    menu(false);
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search pages' }), { target: { value: 'found' } });
    expect(within(screen.getByRole('region', { name: 'Search results' })).queryByText('Example')).toBeNull();
  });

  it('tags the tiles on a phone too, inside a group once it is open', () => {
    wide(true);
    menu(true);
    // Your desk is open on a phone: How you trade is there with its tag.
    expect(tagged()['/twin']).toBe('How you trade: Not on Solo');
  });

  it('tags only pages the menu lists', () => {
    const listed = menuPages(false, true).map((page) => page.href);
    for (const href of Object.keys(ON_SOLO)) expect(listed).toContain(href);
  });
});

describe("the menu's foot", () => {
  const foot = () => [...document.querySelectorAll('[data-menu-foot] a, [data-menu-foot] button')].map((entry) => entry.textContent);
  const withYours = () =>
    render(<ExploreMenu items={menuPages(false)} buckets={NAV_BUCKETS} isActive={() => false} pinned={[]} onNavigate={() => {}} onFeedback={() => {}} yourFeedback />);

  it('is a list of rows on a phone, so no entry is left alone on a second line', () => {
    wide(true);
    withYours();
    expect(foot()).toEqual(['Scan list', "What's new", 'Send feedback', 'Your feedback']);
    expect(document.querySelectorAll('[data-menu-foot] li')).toHaveLength(4);
  });

  it('is one line of words on a laptop', () => {
    withYours();
    expect(foot()).toEqual(['Scan list', "What's new", 'Send feedback', 'Your feedback']);
    expect(document.querySelectorAll('[data-menu-foot] li')).toHaveLength(0);
  });
});

describe('what the tags were read from: each loader, with no store', () => {
  it('Rising names and AI models get the built-in example run, marked as one', async () => {
    expect((await loadEmergingWinnerQueue()).demo).toBe(true);
    expect((await loadLabQueue()).demo).toBe(true);
  });

  it('New listings gets the sample file', async () => {
    expect((await getIposLive(new Date('2027-01-01T00:00:00Z'))).source).toBe('sample');
  });

  it('News that matters gets the sample headlines', async () => {
    expect((await getIntelligenceLive()).source).toBe('sample');
  });

  it('Insiders and expansion gets nothing', async () => {
    expect(await readInsiderFeed()).toEqual({ status: 'empty' });
  });

  it('The world today gets nothing, and asks nobody', async () => {
    const asked = vi.fn();
    expect(await readWorldToday(Date.parse('2027-01-01T00:00:00Z'), asked as unknown as typeof fetch, '', '')).toEqual({ status: 'none' });
    expect(asked).not.toHaveBeenCalled();
  });
});
