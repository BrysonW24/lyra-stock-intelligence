// @vitest-environment jsdom
/**
 * Themes with prices, as explore-themes-v3.html draws it: how many themes rose, each theme's move and 30-day line on its
 * tile, and an opened theme's own chart and company rows, on its page and beside the list on a laptop.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClosesBySymbol } from '@/lib/portfolio-lines';

const { read } = vi.hoisted(() => ({ read: { closes: null as unknown, asked: [] as string[] } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, refresh: () => {} }), usePathname: () => '/themes', useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/request-holding-closes', () => ({
  requestHoldingCloses: (key: string) => {
    read.asked.push(key);
    return Promise.resolve(read.closes);
  },
}));

import { finishedCloses } from '@/components/radar/finished-closes';
import { smallCapsDay, type ClosesByName } from '@/components/smallcaps/day';
import { ThemeDossier } from '@/components/themes/ThemeDossier';
import { ThemeRadar } from '@/components/themes/ThemeRadar';
import { carriedBy, themeFigures, themeSides, themesDay, type ThemesDay } from '@/components/themes/day';
import { getThemeCompanies, getThemes, scoreThemeCompanies } from '@/lib/world-radar';

/** Every weekday up to Thu 24 Dec 2026, oldest first. */
const weekdays = (count: number, to = '2026-12-24') => {
  const days: string[] = [];
  for (let at = Date.parse(`${to}T00:00:00Z`); days.length < count; at -= 86_400_000) {
    const day = new Date(at);
    if (day.getUTCDay() % 6 !== 0) days.unshift(day.toISOString().slice(0, 10));
  }
  return days;
};
/** A flat run at 100, then the day's move. */
const moved = (percent: number, count = 280, to?: string) => {
  const dates = weekdays(count, to);
  return { dates, closes: dates.map((_, at) => (at === dates.length - 1 ? 100 + percent : 100)), lastDayFinished: true };
};
const closesOf = (moves: Record<string, ReturnType<typeof moved>>): ClosesByName => Object.fromEntries(Object.entries(moves).map(([symbol, series]) => [symbol, finishedCloses(symbol, series)]));
const said = (el: Element | null = document.body) => el!.textContent!.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const THEMES = getThemes();
const COUNT = (slug: string) => getThemeCompanies(slug).length;
/** Three down, one flat, one with too few prices, and the rest up. */
const DAY: ThemesDay = {
  day: '2026-12-24',
  themes: Object.fromEntries(
    THEMES.filter(({ slug }) => slug !== 'fusion-energy').map(({ slug }, at) => [slug, { move: at < 3 ? -1.2 : at === 3 ? 0 : 1.9, line: [0, 2, at < 3 ? -3 : 6], counted: COUNT(slug) - (slug === 'semiconductors' ? 1 : 0) }]),
  ),
};
const list = async (day: Promise<ThemesDay | null> = Promise.resolve(DAY)) => {
  await act(async () => void render(<ThemeRadar themes={THEMES} day={day} />));
};
const tiles = () => within(screen.getByRole('list', { name: /^Themes, / })).getAllByRole('listitem');
const tile = (name: string) => tiles().find((one) => said(one).startsWith(name))!;
const wide = () => vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('1280'), media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));

const GRID = getThemeCompanies('power-grid').map(({ symbol }) => symbol);
/** Every company of Power Grid up 1%, but the first, which fell 2%. */
const GRID_CLOSES: ClosesBySymbol = Object.fromEntries(GRID.map((symbol, at) => [symbol, moved(at === 0 ? -2 : 1)]));
const GRID_MOVE = `+${((GRID.length - 1 - 2) / GRID.length).toFixed(1)}%`;

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-27T07:00:00Z'), toFake: ['Date'] });
  window.history.replaceState(null, '', '/themes');
  Object.assign(read, { closes: GRID_CLOSES, asked: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the sums', () => {
  const four = { A: moved(1), B: moved(2), C: moved(3), D: moved(6) };

  it('average the move and the line over the same companies, so the line ends on what they did', () => {
    const closes = closesOf({ ...four, YOUNG: moved(90, 10) });
    const figures = themeFigures(['A', 'B', 'C', 'D', 'YOUNG'], closes, smallCapsDay(closes)!)!;
    // YOUNG has closed for ten days only: it is in neither, or its 90% would be the theme's move and not its line.
    expect(figures.counted).toBe(4);
    expect(figures.move).toBeCloseTo(3);
    expect(figures.line.at(0)).toBe(0);
    expect(figures.line.at(-1)).toBeCloseTo(3);
  });

  it('leave out a company listed abroad, which trades other days', () => {
    const closes = closesOf({ ...four, 'AI.PA': moved(50) });
    expect(themeFigures(['A', 'B', 'C', 'D', 'AI.PA'], closes, smallCapsDay(closes)!)).toMatchObject({ counted: 4 });
  });

  it('give no figure under three companies, or under six in ten of a theme', () => {
    const closes = closesOf(four);
    const on = smallCapsDay(closes)!;
    expect(themeFigures(['A', 'B'], closes, on)).toBeNull();
    expect(themeFigures(['A', 'B', 'C', 'X', 'Y'], closes, on)).toMatchObject({ counted: 3 });
    expect(themeFigures(['A', 'B', 'C', 'X', 'Y', 'Z'], closes, on)).toBeNull();
  });

  it('name the one company that made much of a move, with the average of the others', () => {
    const closes = closesOf({ A: moved(-1), B: moved(-2), C: moved(-3), N: moved(-30) });
    const carried = carriedBy(['A', 'B', 'C', 'N'], closes, smallCapsDay(closes)!)!;
    expect(carried.symbol).toBe('N');
    expect(carried.move).toBeCloseTo(-30);
    expect(carried.others).toBeCloseTo(-2);
  });

  it('name none when the move is shared, is small, was held back by the one, or is of three companies', () => {
    const of = (moves: number[]) => {
      const closes = closesOf(Object.fromEntries(moves.map((move, at) => [`S${at}`, moved(move)])));
      return carriedBy(Object.keys(closes), closes, smallCapsDay(closes)!);
    };
    expect(of([3, 4, 4, 5, 4])).toBeNull();
    expect(of([0.1, 0.1, 0.1, 0.9])).toBeNull();
    expect(of([4, 4, 4, 4, -6])).toBeNull();
    expect(of([1, 1, 30])).toBeNull();
    // The -11 pulls the average further than the +12 does, so the +12 did not move it most.
    expect(of([12, 1, 1, 1, -11])).toBeNull();
  });

  it('put every theme on one day, and count a theme that only rounds to nothing as flat', () => {
    const closes = closesOf({ ...four, E: moved(0.04), F: moved(0.01), G: moved(-0.02), H: moved(-4), I: moved(-5), J: moved(-6), OLD: moved(9, 280, '2026-12-23') });
    const day = themesDay(closes, { up: ['A', 'B', 'C', 'D', 'OLD'], still: ['E', 'F', 'G'], down: ['H', 'I', 'J'], none: ['X', 'Y', 'Z'] })!;
    expect(day.day).toBe('2026-12-24');
    expect(Object.keys(day.themes)).toEqual(['up', 'still', 'down']);
    expect(day.themes.up!.counted).toBe(4);
    expect(themeSides(day)).toEqual({ up: 1, down: 1, flat: 1 });
    expect(themesDay({}, { up: ['A'] })).toBeNull();
  });
});

describe('the list', () => {
  it('opens on how many themes rose, as one bar, with the day and what is not in the count', async () => {
    await list();
    const card = screen.getByRole('region', { name: 'Themes, the day' });
    expect(said(card)).toContain('Themes, Thu 24 Dec');
    expect(said(card)).toContain(`${THEMES.length - 5} of ${THEMES.length - 1} up`);
    expect(said(card)).toContain('1 flat · 1 with too few prices');
    const bar = within(card).getByRole('img', { name: `${THEMES.length - 5} up, 1 flat, 3 down` });
    expect([...bar.querySelectorAll('[data-part]')].map((part) => part.getAttribute('data-part'))).toEqual(['Up', 'Flat', 'Down']);
  });

  it('gives each theme its move in the colour of the move, its line, and how many companies it is of', async () => {
    await list();
    expect(tiles()).toHaveLength(THEMES.length);
    expect(screen.getByText('Average move, Thu 24 Dec · lines show 30 days')).toBeTruthy();
    const falling = tile('AGI Infrastructure');
    expect(said(falling)).toContain('-1.2%');
    expect(falling.querySelector('[data-tile-figure]')!.className).toContain('text-negative-soft');
    expect(falling.querySelector('[data-line]')!.getAttribute('data-line')).toBe('down');
    const rising = tiles().find((one) => said(one).includes('+1.9%'))!;
    expect(rising.querySelector('[data-tile-figure]')!.className).toContain('text-positive');
    // One of its companies had no month of closes, so the tile says how many the average is of.
    expect(said(tile('Semiconductors'))).toContain(`${COUNT('semiconductors') - 1} of ${COUNT('semiconductors')} companies`);
    expect(within(tile('Semiconductors')).getByRole('link', { name: new RegExp(`^Semiconductors, .* on Thu\\s24\\sDec, the average of ${COUNT('semiconductors') - 1} of its ${COUNT('semiconductors')} companies$`) })).toBeTruthy();
    expect(screen.getByText(/^Every chart runs from /)).toBeTruthy();
  });

  it('says a theme has too few prices, and draws it no line', async () => {
    await list();
    expect(said(tile('Fusion Energy'))).toContain('Too few prices');
    expect(tile('Fusion Energy').querySelector('[data-line]')).toBeNull();
  });

  it('shows the themes before their prices, and keeps the chosen order when they arrive', async () => {
    let arrive: (day: ThemesDay) => void = () => undefined;
    await list(new Promise((resolve) => { arrive = resolve; }));
    expect(tiles()).toHaveLength(THEMES.length);
    expect(tiles()[0]!.querySelectorAll('[data-skeleton]')).toHaveLength(2);
    const day = screen.getByRole('region', { name: 'Themes, the day' });
    expect(within(day).getByText('Reading the prices')).toBeTruthy();
    // The loading frame's three shapes: the day, the count and the bar.
    expect(day.querySelectorAll('[data-skeleton]')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Least crowded' }));
    const order = () => [...document.querySelectorAll('a[href^="/themes/"]')].map((link) => link.getAttribute('href'));
    const before = order();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(before[0]).toBe(`/themes/${[...THEMES].sort((a, b) => a.crowdingRisk - b.crowdingRisk)[0]!.slug}`);
    await act(async () => arrive(DAY));
    expect(order()).toEqual(before);
    expect(document.querySelector('[data-skeleton]')).toBeNull();
    expect(said(screen.getByRole('region', { name: 'Themes, the day' }))).toContain('Themes, Thu 24 Dec');
  });

  it('says so once when no price could be read, and still lists every theme with a way in', async () => {
    await list(Promise.resolve(null));
    expect(screen.getByText('Data unavailable')).toBeTruthy();
    expect(screen.getByText("Lyra could not read the themes' prices.")).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(document.querySelectorAll('a[href^="/themes/"]')).toHaveLength(THEMES.length);
    expect(document.querySelector('[data-tile-figure], [data-line], [data-skeleton]')).toBeNull();
    expect(said()).not.toContain('lines show 30 days');
  });

  it('names what each dot colour says, one key a stage, and no dot is the green of a rise', async () => {
    await list();
    const keys = within(screen.getByRole('list', { name: 'What a dot means' })).getAllByRole('listitem');
    const colour = (el: Element) => /bg-series-\d|bg-ink-3/.exec(el.querySelector('.rounded-full')!.getAttribute('class')!)?.[0];
    const meaning = new Map(keys.map((key) => [said(key), colour(key)]));
    expect(new Set(meaning.values()).size).toBe(keys.length);
    expect([...meaning.values()]).not.toContain('bg-series-3');
    for (const one of tiles()) {
      const stage = one.querySelector('a')!.getAttribute('aria-label')!.split(', ').find((part) => meaning.has(part))!;
      expect(colour(one), said(one)).toBe(meaning.get(stage));
    }
  });
});

describe('an opened theme', () => {
  const open = async () => {
    const theme = THEMES.find(({ slug }) => slug === 'power-grid')!;
    render(<ThemeDossier theme={theme} nodes={[]} companies={scoreThemeCompanies('power-grid', {})} events={[]} investors={[]} />);
    await act(async () => {});
  };
  const companies = () => within(screen.getByRole('region', { name: 'Top companies' }));

  it('starts with its average move over a chart that names its days and where the closes are from', async () => {
    await open();
    const card = within(screen.getByRole('region', { name: 'Power Grid, the day' }));
    expect(card.getByText('Power Grid, Thu 24 Dec')).toBeTruthy();
    expect(card.getByText(GRID_MOVE)).toBeTruthy();
    expect(card.getByText(`Average of its ${GRID.length} companies`)).toBeTruthy();
    expect(card.getByText('Daily closes: Yahoo Finance')).toBeTruthy();
    expect(card.getAllByRole('radio').map((one) => one.textContent)).toEqual(['1M', '3M', '1Y']);
    expect(card.getByRole('img', { name: `The average of ${GRID.length} companies in Power Grid over a month: ${GRID_MOVE}` })).toBeTruthy();
    // A year goes back past the month the companies were chosen in, and says what that means.
    expect(card.queryByText('The line before then was already known.')).toBeNull();
    fireEvent.click(card.getByRole('radio', { name: '1Y' }));
    expect(card.getByRole('img', { name: /over a year/ })).toBeTruthy();
    expect(card.getByText('The line before then was already known.')).toBeTruthy();
  });

  it('keeps the dated average and its source when the selected history is too short for a chart', async () => {
    read.closes = Object.fromEntries(GRID.map((symbol) => [symbol, moved(1, 45)]));
    await open();
    const card = within(screen.getByRole('region', { name: 'Power Grid, the day' }));
    fireEvent.click(card.getByRole('radio', { name: '1Y' }));
    expect(card.getByText('Too few of these companies have closes this far back.')).toBeTruthy();
    expect(card.getByText('Power Grid, Thu 24 Dec')).toBeTruthy();
    expect(card.getByText('+1.0%')).toBeTruthy();
    expect(card.getByText('Daily closes: Yahoo Finance')).toBeTruthy();
    fireEvent.click(card.getByRole('radio', { name: '1M' }));
    expect(card.getByRole('img', { name: /over a month/ })).toBeTruthy();
    expect(card.getAllByText('Daily closes: Yahoo Finance')).toHaveLength(1);
  });

  it('gives each company its price, the move with its day and 30 days as a line, with the score one tap down', async () => {
    await open();
    const first = scoreThemeCompanies('power-grid', {})[0]!;
    const row = companies().getAllByRole('button', { expanded: false })[0]!;
    const fell = first.symbol === GRID[0];
    expect(said(row)).toContain(fell ? 'US$98.00 -2.0% Thu' : 'US$101.00 +1.0% Thu');
    expect(row.querySelector('[data-line]')!.getAttribute('data-line')).toBe(fell ? 'down' : 'up');
    expect(said(row)).not.toContain(String(first.score.total));
    fireEvent.click(row);
    expect(within(row.nextElementSibling as HTMLElement).getByText('Research score').nextElementSibling?.textContent).toBe(`${first.score.total} of 100`);
    // One read for every company, and none is asked for again when a row opens.
    expect(read.asked).toEqual([[...GRID].sort().join(',')]);
  });

  it('says when one company made much of the day, and what the average is without it', async () => {
    await open();
    expect(screen.queryByText(/moved it most/)).toBeNull();
    cleanup();
    read.closes = Object.fromEntries(GRID.map((symbol, at) => [symbol, moved(at === 0 ? -40 : -1)]));
    await open();
    const card = within(screen.getByRole('region', { name: 'Power Grid, the day' }));
    expect(card.getByText(`${GRID[0]} moved it most: -40.0%.`)).toBeTruthy();
    expect(card.getByText('Without it, the average is -1.0%.')).toBeTruthy();
  });

  it('gives a company listed in Paris or Tokyo its own money and place, and says why it has no move', async () => {
    const symbols = getThemeCompanies('fusion-energy').map(({ symbol }) => symbol);
    read.closes = Object.fromEntries(symbols.map((symbol) => [symbol, moved(1)]));
    render(<ThemeDossier theme={THEMES.find(({ slug }) => slug === 'fusion-energy')!} nodes={[]} companies={scoreThemeCompanies('fusion-energy', {})} events={[]} investors={[]} />);
    await act(async () => {});
    const more = companies().queryByRole('button', { name: /^Show all/ }) ?? screen.queryByRole('button', { name: /^Show all/ });
    if (more) fireEvent.click(more);
    const row = (symbol: string) => companies().getAllByRole('button', { expanded: false }).find((one) => said(one).includes(symbol))!;
    expect(said(row('AI.PA'))).toContain('€101.00 Paris, Thu');
    const tokyo = row('5801.T');
    expect(said(tokyo)).toContain('¥101 Tokyo, Thu');
    fireEvent.click(tokyo);
    const opened = said(tokyo.nextElementSibling);
    expect(opened).toContain('It trades in Tokyo, in yen.');
    expect(opened).toContain("Lyra does not keep Tokyo's trading days, so it gives no day's move.");
    expect(opened).toContain("It is not in the theme's average.");
  });

  it('says the prices are unavailable and draws no line when none was read', async () => {
    read.closes = null;
    await open();
    expect(screen.getByText('Data unavailable')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Power Grid, the day' })).toBeNull();
    expect(companies().getAllByText('Price not read').length).toBeGreaterThan(0);
    expect(document.querySelector('[data-line], [data-line-room], [data-lines-span]')).toBeNull();
  });

  it('reads the prices again when asked, and the card keeps focus', async () => {
    read.closes = null;
    await open();
    read.closes = Object.fromEntries(GRID.map((symbol) => [symbol, moved(1)]));
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again to read the price' })));
    const card = screen.getByRole('region', { name: 'Power Grid, the day' });
    expect(within(card).getByRole('img')).toBeTruthy();
    expect(document.activeElement).toBe(card);
    expect(screen.queryByText('Data unavailable')).toBeNull();
    expect(read.asked).toHaveLength(2);
  });

  it('gives no average when most of its companies have no closes', async () => {
    read.closes = Object.fromEntries(GRID.map((symbol, at) => [symbol, at < 3 ? moved(1) : null]));
    await open();
    expect(screen.getByText('Too few prices for an average')).toBeTruthy();
    expect(screen.queryByText('Data unavailable')).toBeNull();
  });
});

describe('on a laptop', () => {
  it('opens a theme beside the list, moves the news under the tiles, and Back puts the cursor on its tile', async () => {
    wide();
    await list();
    const news = () => screen.getByRole('region', { name: 'Capital archive · June 2026' });
    const grid = () => within(tile('Power Grid')).getByRole('button');
    fireEvent.click(grid());
    await act(async () => {});
    const opened = screen.getByRole('region', { name: 'Power Grid opened' });
    expect(document.activeElement).toBe(opened);
    expect(grid().getAttribute('aria-current')).toBe('true');
    expect(within(opened).getByRole('region', { name: 'Power Grid, the day' })).toBeTruthy();
    expect(within(opened).getByText('Research scores, written June 2026')).toBeTruthy();
    expect(within(opened).getByRole('link', { name: 'Open Power Grid' }).getAttribute('href')).toBe('/themes/power-grid');
    expect(news().compareDocumentPosition(opened) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(opened).getByRole('button', { name: 'Back' }));
    expect(screen.queryByRole('region', { name: 'Power Grid opened' })).toBeNull();
    expect(document.activeElement).toBe(grid());
    expect(news()).toBeTruthy();
  });
});
