// @vitest-environment jsdom
/**
 * The themes on Rising names, as explore-emerging-winners-b-v3.html draws them: a tile for each theme with a ranked
 * name, the names of the one pressed, and each name's theme on its row by that theme's own icon.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { AnchorHTMLAttributes } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; prefetch?: boolean }) => <a href={href} {...rest}>{children}</a>,
}));
vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

import { EmergingWinnerView } from '@/components/emerging-winner/EmergingWinnerView';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import { listOf } from '@/lib/emerging-winner/list';
import { themedNames } from '@/lib/emerging-winner/themes';
import type { EmergingWinnerQueue } from '@/lib/emerging-winner/types';

const passed = DEMO_QUEUE.queue.find((r) => r.surfaced)!;
const held = DEMO_QUEUE.queue.find((r) => !r.surfaced)!;
/** Five ranked names in two themes and one in none, and a held-back name in a third. The figures are made up. */
const RUN: EmergingWinnerQueue = {
  ...DEMO_QUEUE,
  demo: false,
  generated_at: '2026-12-24T20:00:00Z',
  queue: [
    ...['OKLO', 'ASTS', 'XNON', 'LUNR', 'RKLB', 'VOYG'].map((symbol) => ({ ...passed, symbol, archetype: symbol === 'XNON' ? 'Turnaround' : 'Robotics Platform' })),
    { ...held, symbol: 'RCAT' },
  ],
};
const show = (run = RUN) => render(<EmergingWinnerView list={listOf(run, {}, {}, themedNames())} />);
const names = () => within(screen.getByRole('list', { name: 'Ranked names' })).getAllByRole('listitem').map((row) => row.querySelector('.truncate')!.textContent);
const rowOf = (symbol: string) => screen.getByText(symbol, { selector: 'li .truncate' }).closest('li') as HTMLElement;

beforeEach(() => window.history.replaceState(null, '', '/emerging-winners'));
afterEach(cleanup);

it('has a tile for each theme with a ranked name, the one with most first, and says how many names are in none', () => {
  show();
  const card = screen.getByRole('region', { name: 'By theme' });
  expect(within(card).getAllByRole('button').map((tile) => tile.getAttribute('aria-label'))).toEqual(['Space Economy, 4 names: ASTS, LUNR, RKLB and 1 more', 'Nuclear and Uranium, 1 name: OKLO']);
  expect(within(card).getByText('5 of the 6 ranked are in a Lyra theme.')).toBeTruthy();
  expect(within(card).getByText('Themes: Lyra research, June 2026')).toBeTruthy();
});

it('lists a theme\'s names when its tile is pressed, keeps it in the address, and moves the keyboard to what took its place', () => {
  show();
  fireEvent.click(screen.getByRole('button', { name: /^Space Economy/ }));
  expect(names()).toEqual(['ASTS', 'LUNR', 'RKLB', 'VOYG']);
  // The page names the theme, so no row repeats it.
  expect(rowOf('ASTS').textContent).not.toContain('Theme:');
  expect(screen.getByText('Space Economy · 4 names ranked')).toBeTruthy();
  expect(window.location.search).toBe('?theme=space-economy');
  expect(screen.queryByRole('region', { name: 'By theme' })).toBeNull();
  expect(screen.queryByRole('region', { name: 'This run' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Groups' })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Choose a theme' }));
  // The way to the theme's own page is the last row of the list's card, and not one of its names.
  const way = screen.getByText('Open the Space Economy theme').closest('a')!;
  expect(way.getAttribute('href')).toBe('/themes/space-economy');
  expect(way.closest('section')).toBe(screen.getByRole('list', { name: 'Ranked names' }).closest('section'));
});

it("goes back from a theme to the whole list by the page's own Back, which leaves the page only from there", () => {
  show();
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
  fireEvent.click(screen.getByRole('button', { name: /^Space Economy/ }));
  expect(screen.queryByRole('link', { name: 'Back' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  expect(names()).toHaveLength(6);
  expect(window.location.search).toBe('');
  expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Choose a theme' }));
  expect(screen.getByRole('link', { name: 'Back' })).toBeTruthy();
});

it('goes from one theme to another by its chip, which keeps the keyboard, and back to every name', () => {
  window.history.replaceState(null, '', '/emerging-winners?theme=space-economy');
  show();
  const chips = screen.getByRole('group', { name: 'Themes' });
  // The chosen chip is drawn first, as in every row of chips that scrolls.
  expect(within(chips).getAllByRole('button').map((chip) => chip.textContent)).toEqual(['Space', 'All', 'Nuclear']);
  const nuclear = within(chips).getByRole('button', { name: 'Nuclear' });
  nuclear.focus();
  fireEvent.click(nuclear);
  expect(names()).toEqual(['OKLO']);
  expect(document.activeElement).toBe(nuclear);
  fireEvent.click(within(chips).getByRole('button', { name: 'All' }));
  expect(names()).toHaveLength(6);
  expect(window.location.search).toBe('');
  expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Choose a theme' }));
});

it('marks each name with its theme before its reason, a held-back name too, and gives a name in none no mark', () => {
  window.history.replaceState(null, '', '/emerging-winners?all=1');
  show();
  const mark = rowOf('LUNR').querySelector('[data-reasons]')!.firstElementChild!;
  expect(mark.querySelector('svg.lucide-rocket')).not.toBeNull();
  expect(mark.textContent).toBe('SpaceTheme: Space Economy');
  expect(rowOf('RCAT').textContent).toContain('Theme: Defence and Drones');
  expect(rowOf('XNON').textContent).not.toContain('Theme:');
  // Its theme holds no ranked name, so it has no tile.
  expect(screen.queryByRole('button', { name: /^Defence and Drones/ })).toBeNull();
});

it('marks a name in no theme with its industry, and lists the names of an industry by its chip', () => {
  const industry: Record<string, number> = { XNON: 2834, OKLO: 4911, ASTS: 4899, LUNR: 3760 };
  show({ ...RUN, queue: [...RUN.queue.map((r) => ({ ...r, company: { sic: industry[r.symbol] ?? 7372 } })), { ...passed, symbol: 'XPIL', archetype: 'Turnaround', company: { sic: 2836 } }] });
  const mark = rowOf('XNON').querySelector('[data-reasons]')!.firstElementChild!;
  expect(mark.querySelector('svg.lucide-pill')).not.toBeNull();
  expect(mark.textContent).toBe('MedicinesIndustry: Medicines');
  // A name in a theme keeps the theme's mark alone.
  expect(rowOf('OKLO').textContent).toContain('Theme: Nuclear and Uranium');
  expect(rowOf('OKLO').textContent).not.toContain('Industry:');
  expect(screen.getByText(/Names and industries: SEC\./)).toBeTruthy();
  fireEvent.click(within(screen.getByRole('group', { name: 'Groups' })).getByRole('button', { name: 'Medicines' }));
  expect(names()).toEqual(['XNON', 'XPIL']);
  // The chip says it, so no row repeats it.
  expect(rowOf('XNON').textContent).not.toContain('Industry:');
  expect(window.location.search).toBe('?group=Medicines');
});

it('keeps the chips to industries once the run has them: a name with none, such as one on the ASX, is under All', () => {
  show({ ...RUN, queue: [{ ...passed, symbol: 'XMED', company: { sic: 2834 } }, { ...passed, symbol: 'XSOF', company: { sic: 7372 } }, { ...held, symbol: 'XAU.AX', archetype: 'Speculative narrative' }] });
  const groups = within(screen.getByRole('group', { name: 'Groups' }));
  expect(groups.getAllByRole('button').map((chip) => chip.textContent)).toEqual(['All', 'Medicines', 'Software']);
  expect(rowOf('XAU.AX').textContent).toContain('Speculative narrative');
});

it('marks no industry and names no such source for a run from before the job kept them', () => {
  show();
  expect(document.body.textContent).not.toContain('Industry:');
  expect(document.body.textContent).not.toContain('industries: SEC');
});

it.each(['railways', 'defence-drones'])('shows every name for %s, a theme with no ranked name in the run', (slug) => {
  window.history.replaceState(null, '', `/emerging-winners?theme=${slug}`);
  show();
  expect(names()).toHaveLength(6);
  expect(screen.getByRole('region', { name: 'By theme' })).toBeTruthy();
});

it('holds the place of What it does while an opened name is read on a laptop, with its theme, and only where there will be words', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(min-width: 1280px)', addEventListener: () => {}, removeEventListener: () => {} }));
  vi.stubGlobal('fetch', () => new Promise(() => {}));
  // First, so that it is one of the six names the list shows.
  show({ ...RUN, queue: [{ ...passed, symbol: 'XMED', company: { sic: 2834 } }, ...RUN.queue] });
  const open = (symbol: string) => {
    fireEvent.click(rowOf(symbol).querySelector('button')!);
    return within(screen.getByRole('region', { name: `${symbol} opened` }));
  };
  const card = within(open('LUNR').getByRole('region', { name: 'What it does' }));
  expect(card.getByText('Reading what it does')).toBeTruthy();
  expect(card.getByText('Space Economy').closest('a')!.getAttribute('href')).toBe('/themes/space-economy');
  expect(open('XMED').getByText('Reading what it does')).toBeTruthy();
  expect(open('XNON').queryByRole('region', { name: 'What it does' })).toBeNull();
  vi.unstubAllGlobals();
});

it('has no card of themes when no ranked name is in one', () => {
  show({ ...RUN, queue: RUN.queue.filter(({ symbol }) => symbol === 'XNON') });
  expect(screen.queryByRole('region', { name: 'By theme' })).toBeNull();
  expect(screen.queryByRole('group', { name: 'Choose a theme' })).toBeNull();
});
