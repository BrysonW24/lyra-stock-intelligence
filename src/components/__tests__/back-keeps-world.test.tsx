// @vitest-environment jsdom
/**
 * Back keeps what you chose (v4-07), on The world today (the trend shown, the market opened), How they connect (how
 * long a move, the chart in the middle), If this then what (how far ahead, on the list and on a route) and a sector
 * opened from the market map (the tile ringed, the whole list). "Back" is the page mounted again on the same entry in
 * the browser's history, and "a link" is a new entry, as in back-keeps-choice.test.tsx. The rows are the made-up ones
 * the pages' own tests use, and the sector's companies are made up here.
 */
import type { ReactElement } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {} }), usePathname: () => '/world', useSearchParams: () => new URLSearchParams() }));

import { SectorMap } from '@/components/market/SectorMap';
import { LinksPage } from '@/components/world-links/LinksPage';
import { RoutePage, RoutesList } from '@/components/world-links/RouteViews';
import { WorldWall } from '@/components/world-today/WorldWall';
import type { HeatName } from '@/lib/market/heat-map';
import { count, link, route } from '@/lib/world-links/__tests__/fixtures';
import { linksOf } from '@/lib/world-links/links';
import { routesOf } from '@/lib/world-links/routes';
import { charts, classes, row, run } from '@/lib/world-today/__tests__/fixtures';
import { worldOf } from '@/lib/world-today/world';

const startAt = (address: string) => window.history.replaceState(null, '', address);
beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
  startAt('/world');
});
afterEach(() => {
  cleanup();
  startAt('/');
});

const kept = () => (window.history.state as { lyraKept?: Record<string, unknown> } | null)?.lyraKept;
const followALink = () => window.history.pushState({ __NA: true }, '', window.location.href);
function leaveAndComeBack(page: ReactElement) {
  cleanup();
  return render(page);
}
/** The switch can be drawn twice, for a phone and a laptop: the first is read. */
const checked = (name: string | RegExp) => screen.getAllByRole('radio', { name })[0]!.getAttribute('aria-checked') === 'true';
const choose = (name: string | RegExp) => fireEvent.click(screen.getAllByRole('radio', { name })[0]!);
const LONG = /^18\smths$/;

describe('The world today, on Back', () => {
  const world = worldOf(run(charts.map(({ id }) => row(id))), charts, classes);
  const page = <WorldWall world={world} />;
  const bonds = () => screen.getByRole('button', { name: /^Bonds/ });

  it('keeps the trend shown and the market opened, and opens as usual from a link', () => {
    render(page);
    expect(checked('Week')).toBe(true);
    choose('Day');
    fireEvent.click(bonds());
    expect(kept()).toEqual({ 'world.frame': 'd', 'world.open': world.markets.find(({ title }) => title.startsWith('Bonds'))!.key });

    leaveAndComeBack(page);
    expect(checked('Day')).toBe(true);
    expect(bonds().getAttribute('aria-expanded')).toBe('true');

    cleanup();
    followALink();
    render(page);
    expect(checked('Week')).toBe(true);
    expect(bonds().getAttribute('aria-expanded')).toBe('false');
  });

  it('ignores a kept trend the switch does not have, and a kept market that is not here', () => {
    window.history.replaceState({ lyraKept: { 'world.frame': 'toString', 'world.open': 'constructor' } }, '', '/world');
    render(page);
    expect(checked('Week')).toBe(true);
    expect(screen.queryAllByRole('button', { expanded: true })).toHaveLength(0);
  });
});

describe('How they connect, on Back', () => {
  const map = linksOf([link('EQ17', 'CM01', 'linked', 0.62), link('CM04', 'CM01', 'linked', 0.76), link('EQ30', 'BD04', 'linked', -0.55)]);
  const star = () => screen.getByRole('list', { name: /^What .* moves with$/ }).getAttribute('aria-label');

  it('keeps how long a move and the chart in the middle', () => {
    startAt('/world/links');
    const page = <LinksPage map={map} />;
    render(page);
    const first = star();
    choose('Month');
    fireEvent.click(screen.getByRole('button', { name: /Show US energy$/ }));
    expect(star()).toBe('What US energy moves with');
    expect(kept()).toEqual({ 'world.links.tab': 'month', 'world.links.of': 'EQ17' });

    leaveAndComeBack(page);
    expect(checked('Month')).toBe(true);
    expect(star()).toBe('What US energy moves with');

    cleanup();
    followALink();
    render(page);
    expect(checked('Week')).toBe(true);
    expect(star()).toBe(first);
  });

  it('opens on the chart a link names, on a new entry, whatever was kept before', () => {
    startAt('/world/links');
    render(<LinksPage map={map} />);
    fireEvent.click(screen.getByRole('button', { name: /Show US energy$/ }));
    cleanup();
    window.history.pushState({ __NA: true }, '', '/world/links?of=BD04');
    render(<LinksPage map={map} start="BD04" />);
    expect(star()).not.toBe('What US energy moves with');
  });

  it('ignores a kept chart that is not on the map', () => {
    window.history.replaceState({ lyraKept: { 'world.links.of': 'toString', 'world.links.tab': 'year' } }, '', '/world/links');
    render(<LinksPage map={map} />);
    expect(checked('Week')).toBe(true);
    expect(star()).not.toContain('toString');
  });
});

describe('If this, then what, on Back', () => {
  const stored = route('oil_up', [['FX02', 'down', count(20, 41, 50, 'no_better')], ['AU06', 'up', count(33, 41, 54, 'more')]]);
  const routes = routesOf([stored]).routes;

  it('keeps how far ahead on the list of routes', () => {
    startAt('/world/then');
    const page = <RoutesList routes={routes} />;
    render(page);
    expect(checked('Week')).toBe(true);
    choose(LONG);
    expect(kept()).toEqual({ 'world.then.tab': 'long' });

    leaveAndComeBack(page);
    expect(checked(LONG)).toBe(true);

    cleanup();
    followALink();
    render(page);
    expect(checked('Week')).toBe(true);
  });

  it('keeps how far ahead on a route, and a link that names another is a new entry that opens on it', () => {
    startAt('/world/then/oil_up?ahead=month');
    const page = <RoutePage route={routes[0]!} start="month" />;
    render(page);
    expect(checked('Month')).toBe(true);
    choose('Day');
    expect(kept()).toEqual({ 'world.route.tab': 'day' });

    leaveAndComeBack(page);
    expect(checked('Day')).toBe(true);

    cleanup();
    window.history.pushState({ __NA: true }, '', '/world/then/oil_up?ahead=week');
    render(<RoutePage route={routes[0]!} start="week" />);
    expect(checked('Week')).toBe(true);
  });
});

describe('A sector opened, on Back', () => {
  // Example companies, largest first: four with a tile of their own on a phone, four small ones that share one.
  const names: HeatName[] = [['TSTA', 4500, 1.8], ['TSTB', 3900, -0.4], ['TSTC', 3600, 0.6], ['TSTD', 1600, 2.4], ['TSTE', 60, -1], ['TSTF', 50, -0.3], ['TSTG', 40, 0], ['TSTH', 30, 0.2]]
    .map(([symbol, weight, move]) => ({ key: symbol as string, name: symbol as string, weight: weight as number, symbol: symbol as string, company: `Example ${symbol}`, price: 100, move: move as number, priceDay: 'Wed 23 Dec', group: 'technology' }));
  const page = <SectorMap name="Technology" names={names} unsized={0} market={{ when: 'on Wednesday', day: 'Wed 23 Dec', open: false }} />;
  const phoneMap = () => within(document.querySelector<HTMLElement>('[data-map="phone"]')!);
  const ringed = () => phoneMap().getByRole('button', { pressed: true }).textContent;
  const rows = () => within(screen.getByRole('region', { name: 'Largest first' })).getAllByRole('link').length;

  it('keeps the tile ringed and the whole list, and opens as usual from a link', () => {
    startAt('/market/technology');
    render(page);
    expect(ringed()).toContain('TSTA');
    const few = rows();
    expect(few).toBeLessThan(8);
    fireEvent.click(phoneMap().getByRole('button', { name: /^TSTB/ }));
    fireEvent.click(phoneMap().getByRole('button', { name: /^\d smaller/ }));
    expect(kept()).toEqual({ 'sector.picked': 'TSTB', 'sector.all': true });

    leaveAndComeBack(page);
    expect(ringed()).toContain('TSTB');
    expect(rows()).toBe(8);

    cleanup();
    followALink();
    render(page);
    expect(ringed()).toContain('TSTA');
    expect(rows()).toBe(few);
  });

  it('ignores a kept name that is not in this sector', () => {
    window.history.replaceState({ lyraKept: { 'sector.picked': 'toString', 'sector.all': 'yes' } }, '', '/market/technology');
    render(page);
    expect(ringed()).toContain('TSTA');
    expect(rows()).toBeLessThan(8);
  });
});
