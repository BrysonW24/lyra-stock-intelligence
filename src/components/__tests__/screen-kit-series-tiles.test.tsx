// @vitest-environment jsdom
/**
 * The kit's small chart tile for things with no logo. A price tile (explore-commodities-v3.html): the name with the
 * change over the line beside it, the line, then the price with the newest move, every line on one scale. A figure
 * tile (explore-economy-v3.html): the name, the figure, a grey line on its own scale, then a few quiet words.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SeriesTiles, type SeriesTile } from '@/components/ScreenKitSeriesTiles';

// Draws what the tile hands to next/link, so its own prefetch setting can be read.
vi.mock('next/link', () => ({
  default: ({ href, prefetch, children, ...rest }: { href: string; prefetch?: boolean; children?: ReactNode }) => (
    <a href={href} data-prefetch={String(prefetch)} {...rest}>{children}</a>
  ),
}));

afterEach(cleanup);

const up: SeriesTile = { name: 'Example metal', since: '+2.4%', sinceTone: 'up', values: [0, 1, 2.4], price: 'US$4,545', day: '+1.0%', dayTone: 'up', href: '/commodities/example-metal' };
const down: SeriesTile = { name: 'Example fuel', since: '-7.1%', sinceTone: 'down', values: [0, -4, -7.1], price: 'US$58.50', day: '-2.5%', dayTone: 'down', href: '/commodities/example-fuel' };
const items = () => within(screen.getByRole('list', { name: 'Example materials' })).getAllByRole('listitem');
/** How far down its own picture a line ends, from its drawn path: 4 is the top and 96 the foot. */
const endsAt = (tile: Element) => Number(tile.querySelector('[data-line]')!.getAttribute('d')!.split(' ').at(-1));

describe('SeriesTiles', () => {
  it('draws each tile as one link: name and change, the line, then the price and the newest move', () => {
    render(<SeriesTiles label="Example materials" tiles={[up, down]} />);
    const [first, second] = items();
    expect(within(first!).getByRole('link').getAttribute('href')).toBe('/commodities/example-metal');
    expect(first!.textContent).toBe('Example metal+2.4%US$4,545+1.0%');
    expect(first!.querySelector('[data-tile-since]')!.className).toContain('text-positive');
    expect(first!.querySelector('[data-line]')!.getAttribute('data-line')).toBe('up');
    expect(second!.querySelector('[data-tile-since]')!.className).toContain('text-negative-soft');
    expect(second!.querySelector('[data-tile-day]')!.className).toContain('text-negative-soft');
    expect(second!.querySelector('[data-line]')!.getAttribute('data-line')).toBe('down');
  });

  it('draws every line on one scale and names it once, so a larger move is a taller line', () => {
    render(<SeriesTiles label="Example materials" tiles={[up, down]} />);
    expect(screen.getByText('Every chart runs from -10% to +5%.')).toBeTruthy();
    const [first, second] = items();
    // On -10% to +5%, 0% sits a third of the way down: +2.4% ends above it and -7.1% far below.
    expect(endsAt(first!)).toBeLessThan(30);
    expect(endsAt(second!)).toBeGreaterThan(70);
  });

  it('names no scale for one tile, and draws no line where there is no series', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, values: undefined, since: undefined }]} />);
    expect(screen.queryByText(/^Every chart runs/)).toBeNull();
    expect(items()[0]!.querySelector('svg')).toBeNull();
    expect(items()[0]!.textContent).toBe('Example metalUS$4,545+1.0%');
  });

  it('leaves out a move that is not known, and never cuts a name or a note', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, day: undefined, name: 'An example material with a long name', note: 'Close Tue 22 Dec' }]} />);
    const [tile] = items();
    expect(tile!.querySelector('[data-tile-day]')).toBeNull();
    expect(within(tile!).getByText('Close Tue 22 Dec')).toBeTruthy();
    const cut = [...tile!.querySelectorAll('*')].filter((el) => /(^| )(truncate|line-clamp-\d+)( |$)/.test(el.getAttribute('class') ?? ''));
    expect(cut).toEqual([]);
  });

  it('puts the days under a line only where the caller gives them', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, days: { from: '2026-11-22', to: '2026-12-23' } }, down]} />);
    const [first, second] = items();
    expect(first!.querySelector('[data-line-days]')!.textContent).toContain('22 Nov');
    expect(second!.querySelector('[data-line-days]')).toBeNull();
  });

  it('says the whole tile to a screen reader in the words the caller gives', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, said: 'Example metal: US$4,545 per troy ounce at the close Wed 23 Dec' }]} />);
    expect(screen.getByRole('link', { name: 'Example metal: US$4,545 per troy ounce at the close Wed 23 Dec' })).toBeTruthy();
  });

  it('marks the tile whose chart is showing beside the list, from 1280 wide only, and says so to a screen reader', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, picked: true }, down]} />);
    const [first, second] = items().map((item) => item.querySelector('a')!);
    expect(first!.getAttribute('data-picked')).toBe('true');
    expect(first!.getAttribute('aria-current')).toBe('true');
    expect(first!.className).toContain('xl:bg-blue-tint');
    expect(first!.className).not.toMatch(/(^| )bg-blue-tint/);
    expect(second!.hasAttribute('data-picked')).toBe(false);
    expect(second!.hasAttribute('aria-current')).toBe(false);
  });

  it('marks a picked tile that is a button the same way', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, onOpen: () => undefined, picked: true }, { ...down, onOpen: () => undefined }]} />);
    const [first, second] = items().map((item) => item.querySelector('button')!);
    expect(first!.getAttribute('aria-current')).toBe('true');
    expect(first!.getAttribute('data-picked')).toBe('true');
    expect(second!.hasAttribute('aria-current')).toBe(false);
    expect(second!.hasAttribute('data-picked')).toBe(false);
  });

  it('waits for the tap before loading a ticker page, and keeps the default for any other', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, href: '/tickers/EXA' }, down]} />);
    const [first, second] = items().map((item) => item.querySelector('a')!);
    expect(first!.getAttribute('data-prefetch')).toBe('false');
    expect(second!.getAttribute('data-prefetch')).toBe('undefined');
  });

  it('draws a figure that is not a price over a grey line, with quiet words at the foot', () => {
    render(<SeriesTiles label="Example figures" tiles={[{ name: 'Example rate', figure: '4.85%', values: [4.35, 4.35, 4.6, 4.85], plain: true, note: 'Held, 9 Dec', href: '/economy/example-rate' }]} />);
    const tile = within(screen.getByRole('list', { name: 'Example figures' })).getByRole('listitem');
    expect(tile.textContent).toBe('Example rate4.85%Held, 9 Dec');
    expect(tile.querySelector('[data-tile-figure]')!.textContent).toBe('4.85%');
    // A rate that rose is not good news, so the line takes no side.
    const line = tile.querySelector('[data-line]')!;
    expect(line.getAttribute('data-line')).toBe('plain');
    expect(line.getAttribute('class')).toContain('stroke-ink-3');
    expect(line.getAttribute('class')).not.toMatch(/stroke-(positive|negative)/);
  });

  it('keeps a grey line on its own scale, and names no shared one for figures of different kinds', () => {
    const rate: SeriesTile = { name: 'Example rate', figure: '4.85%', values: [4.35, 4.85], plain: true, href: '/economy/example-rate' };
    const count: SeriesTile = { name: 'Example count', figure: '12,400', values: [11_000, 12_400], plain: true, href: '/economy/example-count' };
    render(<SeriesTiles label="Example figures" tiles={[rate, count]} />);
    expect(screen.queryByText(/^Every chart runs/)).toBeNull();
    // Each fills its own picture: both end at the top, though one rose by half a point and one by 1,400.
    const tiles = within(screen.getByRole('list', { name: 'Example figures' })).getAllByRole('listitem');
    expect(tiles.map(endsAt)).toEqual([4, 4]);
  });

  it('leaves a grey line out of the scale the price lines share', () => {
    const rate: SeriesTile = { name: 'Example rate', figure: '4.85%', values: [4.35, 4.85], plain: true, href: '/economy/example-rate' };
    render(<SeriesTiles label="Example materials" tiles={[up, down, rate]} />);
    // The rate's 4.35 to 4.85 is not a percent change, so the scale is the two prices' alone.
    expect(screen.getByText('Every chart runs from -10% to +5%.')).toBeTruthy();
  });

  it('says what a figure is for in quiet words beside it, where that is not a move', () => {
    render(<SeriesTiles label="Example figures" tiles={[{ name: 'Example output', values: [1, 0.8, 0.5], plain: true, price: '+0.5%', day: 'Sep qtr', dayTone: 'quiet', href: '/economy/example-output' }]} />);
    const tile = within(screen.getByRole('list', { name: 'Example figures' })).getByRole('listitem');
    expect(tile.textContent).toBe('Example output+0.5%Sep qtr');
    expect(tile.querySelector('[data-tile-day]')!.className).toContain('text-ink-3');
  });

  it('is a button where it opens its chart in place, named in the words the caller gives', () => {
    const open = vi.fn();
    render(<SeriesTiles label="Example materials" tiles={[{ ...up, said: 'Example metal: put its chart first', onOpen: open }]} />);
    const tile = within(screen.getByRole('list', { name: 'Example materials' })).getByRole('listitem');
    expect(tile.querySelector('a')).toBeNull();
    fireEvent.click(within(tile).getByRole('button', { name: 'Example metal: put its chart first' }));
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('puts each of several quiet words on a line of its own, and leaves out an empty one', () => {
    render(<SeriesTiles label="Example figures" tiles={[{ name: 'Example rate', figure: '4.9%', note: ['Year to Oct', '', 'Read 25 Dec'], href: '/economy/example-rate' }]} />);
    const notes = [...screen.getByRole('link').querySelectorAll('[data-tile-note]')];
    expect(notes.map((line) => line.textContent)).toEqual(['Year to Oct', 'Read 25 Dec']);
    for (const line of notes) expect(line.className.split(' ')).toEqual(expect.arrayContaining(['block', 'break-words']));
  });

  it('holds the room of a figure still being read, with its name and its link in place', () => {
    const { container } = render(<SeriesTiles label="Sections" tiles={[{ name: 'Australian Growth', reading: true, note: '2 of 4 charts', href: '/economy/chart-pack?section=australian-growth' }]} />);
    const tile = screen.getByRole('link', { name: /Australian Growth/ });
    expect(tile.getAttribute('href')).toBe('/economy/chart-pack?section=australian-growth');
    const shapes = [...tile.querySelectorAll('[data-skeleton]')];
    expect(shapes).toHaveLength(2);
    for (const shape of shapes) expect(shape.getAttribute('aria-hidden')).toBe('true');
    // Each is the height of what comes, the figure's line and then its picture, so the tile does not grow.
    expect(shapes[0]!.className).toContain('h-[24px]');
    expect(shapes[1]!.className).toContain('h-[36px]');
    expect(container.querySelector('[data-line], [data-tile-figure]')).toBeNull();
    expect(screen.getByRole('list', { name: 'Sections' }).getAttribute('aria-busy')).toBe('true');
  });

  it('loads a page ahead or not as the caller says', () => {
    render(<SeriesTiles label="Example figures" tiles={[{ name: 'Example rate', figure: '4.9%', prefetch: false, href: '/economy/example-rate' }]} />);
    expect(screen.getByRole('link').getAttribute('data-prefetch')).toBe('false');
  });

  it('is not a link without a page to open, as for a figure that was not read', () => {
    render(<SeriesTiles label="Example figures" tiles={[{ name: 'Example rate', figure: 'Not read', note: 'Example table, tried 13 Dec' }]} />);
    const tile = within(screen.getByRole('list', { name: 'Example figures' })).getByRole('listitem');
    expect(tile.textContent).toBe('Example rateNot readExample table, tried 13 Dec');
    expect(tile.querySelector('a')).toBeNull();
    expect(tile.querySelector('svg')).toBeNull();
  });

  it('draws nothing for no tiles', () => {
    const { container } = render(<SeriesTiles label="Example materials" tiles={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('draws a theme: its icon before the name, its move toned as the figure, and a dot before its last words', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ name: 'Example theme', icon: Zap, figure: '-1.4%', figureTone: 'down', values: [0, -2, -1], note: '14 companies', noteSlot: 6 }, { name: 'Example rate', figure: '4.85%', note: 'Held, 9 Dec' }]} />);
    const [theme, rate] = items();
    // The icon says nothing to a screen reader, and makes way for the name on phones through 439px.
    const icon = theme!.querySelector('svg')!;
    expect(icon.getAttribute('aria-hidden')).toBe('true');
    expect(icon.getAttribute('class')).toContain('max-[439px]:hidden');
    expect(theme!.querySelector('[data-tile-figure]')!.className).toContain('text-negative-soft');
    expect(theme!.querySelector('[data-series-dot]')!.className).toContain('bg-series-7');
    expect(theme!.textContent).toBe('Example theme-1.4%14 companies');
    // A figure with no direction stays in ink, and words with no key have no dot.
    expect(rate!.querySelector('[data-tile-figure]')!.className).toContain('text-ink');
    expect(rate!.querySelector('[data-series-dot]')).toBeNull();
  });

  it('holds the room of a figure and a line still being read, while the tile can be read and pressed', () => {
    render(<SeriesTiles label="Example materials" tiles={[{ name: 'Example theme', reading: true, note: '14 companies', href: '/visual-library' }]} />);
    expect(items()[0]!.querySelectorAll('[data-skeleton]')).toHaveLength(2);
    expect(within(items()[0]!).getByRole('link').textContent).toBe('Example theme14 companies');
  });
});
