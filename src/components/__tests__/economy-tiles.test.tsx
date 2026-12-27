// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn(), back: vi.fn(), prefetch: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => router }));

import { EconomyReport, findingWords } from '@/components/economy/EconomyReport';
import { CHART_PACK, CHART_PACK_PDF } from '@/lib/economy/chart-pack-map';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';

/** The page at a width: from 1280 a figure opens in the right panel, under it as its own page (explore-economy-v3.html). */
function at(width: number) {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 1280px') && width >= 1280,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.clearAllMocks();
  // Most of these read the opened figure, which the panel shows from 1280.
  at(1280);
});

afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

/** The tiles: each figure's link, named by its reading. Related figures inside the panel carry no such name. */
const tiles = () => [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/economy/"][aria-label]')].filter((a) => !a.closest('[role=dialog]'));
const tile = (name: string) => tiles().find((b) => b.getAttribute('aria-label')?.startsWith(`${name} `))!;
/** A tile's own words, top to bottom: its name, its figure, then what is under its line. */
const said = (name: string) => [...tile(name).querySelectorAll('[data-tile-figure], [data-tile-note]')].map((el) => el.textContent);
const card = (title: string) => [...document.querySelectorAll('section')].find((s) => s.querySelector('h2')?.textContent === title)!;
/** The names of a card's tiles, in order. */
const names = (title: string) => [...card(title).querySelectorAll('a')].map((a) => a.querySelector('span')?.textContent);
/** The opened detail. Read the named dialog directly: the drawer's safe-area padding breaks jsdom's style walker. */
const dialog = (name: string) => screen.getByLabelText(name, { selector: '[role=dialog]' });

it('draws the five groups of the render, and opens a dated detail with its verdict and its Chart Pack section', () => {
  const history = Array.from({ length: 37 }, (_, n) => ({
    period: new Date(Date.UTC(2023, 8 + n, 1)).toISOString().slice(0, 7),
    value: n === 36 ? 4.3 : 4,
  }));
  const read = readEconomy(JUNE_2026.map((i) => i.id === 'cpi' ? { ...i, history: history.slice(-8), chartHistory: history } : i));
  render(<EconomyReport read={read} today="2026-12-15" />);
  // The page carries the name the menu opens it by.
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Australian Economy');
  expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/');
  expect([...document.querySelectorAll('h2')].map((h) => h.textContent)).toEqual(expect.arrayContaining(['Rates and prices', 'Growth', 'Jobs and pay', 'Households']));
  // Underemployment, participation and the contributions to growth are one tap deeper, in a detail.
  expect(tiles()).toHaveLength(11);
  expect(document.body.textContent).not.toContain('Contributions to GDP growth');
  expect(tile('Underemployment')).toBeUndefined();
  // Hours worked and Income per person gave up their tiles: they stay in the living verdict's Related figures.
  expect(tile('Hours worked')).toBeUndefined();
  expect(tile('Income per person')).toBeUndefined();
  // A tile is a figure and its period. This year's goes without saying to the eye; a screen reader hears it whole.
  expect(said('Jobs growth')).toEqual(['+0.7%', 'Year to Nov']);
  expect(tile('Jobs growth').getAttribute('aria-label')).toBe('Jobs growth +0.7%, Year to Nov 2026');
  expect(said('House prices')).toEqual(['-0.07%', 'Year to Sep qtr']);
  expect(tile('House prices').getAttribute('aria-label')).toBe('House prices -0.07%, Year to Sep qtr 2026');
  expect(names('Jobs and pay').slice(0, 2)).toEqual(['Unemployment', 'Jobs growth']);
  expect(names('Households')).toEqual(['Household saving', 'House prices']);
  const cpi = tile('Inflation');
  // Its line starts three years back, and a screen reader hears from when.
  expect(said('Inflation')).toEqual(['4.3%', 'Year to Sep']);
  expect(cpi.getAttribute('aria-label')).toBe('Inflation 4.3%, Year to Sep 2026, line from Sep 2023');
  // Growth that its series gives as a plain percent is drawn with its sign, as the drawing has it.
  expect(said('Wages')).toEqual(['+3.2%', 'Year to Jun qtr']);
  // Two across at every width: the cards themselves stand side by side from 1280.
  expect(cpi.closest('ul')?.className.split(' ')).toContain('grid-cols-2');
  expect(screen.getByTestId('economy-cards').className).toContain('xl:grid-cols-');
  // What a tile gave up is one tap down, in its opened figure.
  fireEvent.click(tile('Jobs growth'));
  expect(dialog('Jobs growth').textContent).toContain('Hours worked +2.');
  fireEvent.click(within(dialog('Jobs growth')).getByLabelText('Close'));
  fireEvent.click(tile('GDP per person'));
  expect(dialog('GDP per person').textContent).toContain('Population +1.4%');
  fireEvent.click(within(dialog('GDP per person')).getByLabelText('Close'));
  fireEvent.click(cpi);
  const detail = within(dialog('Inflation'));
  expect(dialog('Inflation').textContent).toContain('Trimmed mean 3.6%');
  // Frame 2 draws the chart at 3 years.
  expect(dialog('Inflation').querySelector('[role=img]')?.getAttribute('aria-label')).toContain('September 2023');
  fireEvent.click(detail.getByText('1Y', { selector: 'button' }));
  expect(dialog('Inflation').querySelector('[role=img]')?.getAttribute('aria-label')).toContain('September 2025');
  expect(detail.queryByText('10Y')).toBeNull();
  // The verdict that sat in "What these figures mean" is in the detail of the figure it reads.
  const prices = read.questions.find((q) => q.id === 'prices')!;
  expect(dialog('Inflation').textContent).toContain(prices.answer);
  expect(dialog('Inflation').textContent).toContain('What this cannot tell you');
  const section = CHART_PACK.find((s) => s.slug === 'australian-inflation')!;
  const drawn = section.charts.filter((c) => c.drawn.length > 0).length;
  // Read the panel directly: a role query walks its styles, which jsdom cannot read.
  const pack = dialog('Inflation').querySelector<HTMLAnchorElement>('section[aria-label="About this figure"] a[href^="/economy/chart-pack"]')!;
  expect(pack.textContent).toContain(`${drawn} charts`);
  expect(pack.getAttribute('href')).toBe('/economy/chart-pack?section=australian-inflation');
});

it('opens the growth detail with the contributions to growth, and the jobs detail with underemployment and participation', () => {
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  fireEvent.click(tile('GDP growth'));
  expect(dialog('GDP growth').textContent).toMatch(/Where the .+'s growth came from/);
  cleanup();
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  fireEvent.click(tile('Unemployment'));
  const related = within(dialog('Unemployment')).getByText('Related figures').closest('details')!;
  expect(related.textContent).toContain('Underemployment');
  expect(related.textContent).toContain('Participation');
  // Each related figure names its agency beside its period.
  const second = [...related.querySelectorAll('li p:last-child')].map((line) => line.textContent ?? '').filter((line) => /20\d\d/.test(line));
  expect(second.length).toBeGreaterThan(1);
  for (const line of second) expect(line).toMatch(/^(ABS|RBA) \u00b7 /);
});

it('keeps the month of an average cash rate with no reading before it, and the credit of a figure with too few to chart', () => {
  const alone = JUNE_2026.map((i) => i.id === 'cashRate' ? { ...i, previous: Number.NaN, history: i.history.slice(-1), chartHistory: undefined } : i);
  render(<EconomyReport read={readEconomy(alone)} today="2026-12-18" />);
  const cash = tile('Average cash rate');
  // Its name says it is the average, so the tile's period does not say it again.
  expect(said('Average cash rate')).toEqual(['4.60%', 'Oct']);
  expect(cash.getAttribute('aria-label')).toBe('Average cash rate 4.60%, Oct 2026 average');
  fireEvent.click(cash);
  const opened = document.querySelector('[role=dialog]')!.textContent ?? '';
  expect(opened).toContain('RBA · 9 Feb 2027');
  expect(opened).toContain('Not enough readings to draw a line.');
  expect(opened).toMatch(/Lyra's chart from RBA data · .*, Oct 2026/);
});

it('keeps the ranges when one has too few readings to draw, so a reader can go back', () => {
  const gap = JUNE_2026.map((i) => i.id === 'cashRate' ? { ...i, history: [{ period: '2016-10', value: 1.5 }, { period: '2018-10', value: 1.5 }, { period: '2026-10', value: 4.6 }], chartHistory: undefined } : i);
  render(<EconomyReport read={readEconomy(gap)} today="2026-12-18" />);
  fireEvent.click(tile('Average cash rate'));
  const opened = () => document.querySelector<HTMLElement>('[role=dialog]')!;
  expect(opened().textContent).toContain('Not enough readings for this period.');
  // Read by its words: a role query walks the panel's styles, which jsdom cannot read.
  fireEvent.click(within(opened()).getByText('10Y', { selector: 'button' }));
  expect(opened().textContent).not.toContain('Not enough readings for this period.');
  expect(opened().querySelector('[role=img]')?.getAttribute('aria-label')).toContain('October 2016');
});

it('shows missing figures without substituting zero, says when they were tried, and retires expired edition metadata', () => {
  const read = readEconomy(JUNE_2026.map((i) => i.id === 'cashRate' ? indicator('cashRate', { provenance: 'unavailable' }) : i));
  render(<EconomyReport read={read} today="2027-02-11" />);
  const cash = screen.getByRole('link', { name: /Cash rate Not read/ });
  // The RBA publishes a series in a statistical table, as the drawing says.
  expect(said('Cash rate')).toEqual(['Not read', 'RBA table, tried 11 Feb']);
  expect(cash.querySelector('svg')).toBeNull();
  expect(cash.textContent).not.toContain('%');
  // The notice counts the tiles that say so under it, as drawn.
  const n = tiles().filter((a) => a.textContent?.includes('Not read')).length;
  expect(n).toBeGreaterThan(0);
  expect(screen.getByText(`${['No', 'One', 'Two', 'Three', 'Four'][n]} ${n === 1 ? 'figure' : 'figures'} could not be read.`)).toBeTruthy();
  expect(screen.getByText(`Lyra shows nothing in ${n === 1 ? 'its' : 'their'} place.`)).toBeTruthy();
  expect(screen.queryByText(/Next pack due/)).toBeNull();
  expect(screen.queryByText(/released 9 Dec/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'RBA Chart Pack' })).toBeTruthy();
  // A year that has turned is said on the tile, so last year's figure is not read as this year's.
  expect(said('GDP growth')).toEqual(['+2.1%', 'Year to Jun qtr 2026']);
  fireEvent.click(tile('GDP growth'));
  expect(dialog('GDP growth').textContent).toContain('+0.4% in the quarter');
});

it('counts the tiles that did not load in the notice above them, and names none of them', () => {
  const gone = new Set(['cashRate', 'unemployment', 'cpiTrimmed']);
  const read = readEconomy(JUNE_2026.map((i) => gone.has(i.id) ? indicator(i.id, { provenance: 'unavailable' }) : i));
  render(<EconomyReport read={read} today="2027-02-11" />);
  // Trimmed mean has no tile of its own: it is read beside Inflation, which loaded.
  expect(tiles().filter((a) => a.textContent?.includes('Not read')).map((a) => a.querySelector('span')?.textContent)).toEqual(['Cash rate', 'Unemployment']);
  expect(screen.getByText('Two figures could not be read.')).toBeTruthy();
  // The drawing's notice is two lines. Each tile says for itself that it was not read, and why.
  expect(read.missing.length).toBeGreaterThan(2);
  expect(screen.queryByText(read.missing.join(', '))).toBeNull();
  expect(said('Unemployment')).toEqual(['Not read', 'ABS figure, tried 11 Feb']);
});

it('names the next figures in the opened figure, the RBA\'s and the ABS\'s each with its own date, and none before the calendar was read', () => {
  const read = readEconomy(JUNE_2026);
  render(<EconomyReport read={read} today="2026-12-18" />);
  // It is the month's average, which can sit off the RBA's target, and its name says so.
  expect(said('Average cash rate')).toEqual(['4.60%', 'Oct']);
  // When the next figures come and how far one moved are one tap down, not on a tile.
  expect(tiles().some((b) => /Next|Up |Down /.test(b.textContent ?? ''))).toBe(false);
  fireEvent.click(tile('Average cash rate'));
  // Frame 2's card names the next figures; the calendar they come from sits under What this measures.
  // Read the panel directly: a role query walks its styles, which jsdom cannot read.
  const opened = () => document.querySelector('[role=dialog]')!;
  expect(opened().textContent).toContain('Up 0.24 pts');
  const parts = () => opened().querySelector('section[aria-label="About this figure"]')!;
  const calendar = (words: string) => [...opened().querySelectorAll('a')].find((a) => a.textContent?.includes(words));
  expect(parts().textContent).toContain('Next figures');
  expect(parts().textContent).toContain('RBA · 9 Feb 2027');
  expect(calendar('RBA schedule')?.getAttribute('href')).toBe('https://www.rba.gov.au/schedules-events/board-meeting-schedules.html');
  cleanup();
  render(<EconomyReport read={read} today="2026-12-18" />);
  fireEvent.click(tile('Inflation'));
  expect(parts().textContent).toContain('ABS · 6 Jan 2027');
  expect(calendar('ABS calendar')?.getAttribute('href')).toBe('https://www.abs.gov.au/release-calendar/future-releases');
  cleanup();
  render(<EconomyReport read={read} today="2026-12-17" />);
  fireEvent.click(tile('Inflation'));
  expect(document.querySelector('[role=dialog]')?.textContent).not.toContain('Next figures');
  expect(calendar('ABS calendar')).toBeUndefined();
});

it('draws the context tiles by group, each with its period and what it is, and opens one without a verdict', () => {
  const live = (id: string, over: object) => indicator(id, { provenance: 'live', agency: 'RBA', history: [], annual: Number.NaN, annualSpan: '', ...over });
  const context = [
    live('dollar', { value: 0.6403, previous: 0.6425, period: '2026-12-17', unit: 'usd' }),
    live('commodityPrices', { value: 3.8, previous: 2.1, period: '2026-11', unit: 'yearChange' }),
    live('bondYield10', { value: 4.993, previous: 5.265, period: '2026-11', unit: 'percent' }),
    live('currentAccount', { value: -5, previous: -4.4, period: '2026-Q3', unit: 'percent' }),
  ];
  const read = { ...readEconomy(JUNE_2026), context };
  render(<EconomyReport read={read} today="2026-12-18" />);
  expect(tiles()).toHaveLength(13);
  expect(tile('The dollar').getAttribute('aria-label')).toContain('US$0.64,');
  expect(said('The dollar')).toEqual(['US$0.64', '17 Dec']);
  expect(said('Commodity prices')).toEqual(['+3.8%', 'Year to Nov']);
  expect(said('10-year bond yield')).toEqual(['4.99%', 'Nov']);
  expect(said('Current account')).toEqual(['-5.0%', 'Of GDP, Sep qtr']);
  expect(document.body.textContent).toContain('Trade and the dollar');
  // What each is, and what it moved by, is in its opened figure.
  for (const [name, words] of [['Commodity prices', 'RBA index'], ['10-year bond yield', 'Down 0.27 pts'], ['Current account', 'Share of GDP']] as const) {
    fireEvent.click(tile(name));
    expect(dialog(name).textContent).toContain(words);
    fireEvent.click(within(dialog(name)).getByLabelText('Close'));
  }
  fireEvent.click(tile('The dollar'));
  const opened = document.querySelector('[role=dialog]')!;
  // The tile quotes two places, as drawn; the detail keeps the RBA's four.
  expect(opened.textContent).toContain('US$0.6403');
  expect(opened.textContent).toContain('What this measures');
  expect(opened.textContent).toContain('RBA release');
  expect(opened.textContent).not.toContain('Related figures');
});

it('says in the finding only what its two figures show, whatever the living-standards verdict, and leaves its period to their tiles', () => {
  const read = readEconomy(JUNE_2026);
  // The finding is the title of the card the page opens on.
  const finding = () => [...document.querySelectorAll('section[aria-label="Output"] h2')].map((el) => el.textContent);
  render(<EconomyReport read={{ ...read, livingStandards: 'under-pressure' }} today="2026-12-15" />);
  // The whole of it: no verdict on who is better off, which these two figures cannot show.
  expect(finding()).toEqual(['Output grew 2.1%, and 0.7% per person']);
  const lead = screen.getByRole('region', { name: 'Output' });
  // Its figures and their period stand under it, and neither is green or red.
  expect(lead.textContent).toContain('Output, year to Jun qtr 2026+2.1%+0.7% per person');
  expect(lead.querySelector('[class*="text-positive"], [class*="text-negative"]')).toBeNull();
  // The line here would be each quarter's growth, which is not the figure over it, so none is drawn.
  expect(lead.querySelector('[role=img]')).toBeNull();
  expect(tile('GDP growth').textContent).toContain('Year to Jun qtr');
  expect(tile('GDP per person').textContent).toContain('Year to Jun qtr');
  cleanup();
  render(<EconomyReport read={{ ...read, livingStandards: 'improving' }} today="2026-12-15" />);
  expect(finding()).toEqual(['Output grew 2.1%, and 0.7% per person']);
  cleanup();
  const shrank = readEconomy(JUNE_2026.map((i) => i.id === 'gdp' ? { ...i, annual: -0.3 } : i));
  render(<EconomyReport read={{ ...shrank, livingStandards: 'under-pressure' }} today="2026-12-15" />);
  expect(finding()).toEqual(['Output fell 0.3%, but grew 0.7% per person']);
});

/** Yearly growth at every quarter from Jun 2023, as the snapshot works it out from the published levels. */
const yearly = (last: number, count = 13) => Array.from({ length: count }, (_, n) => {
  const quarter = 2026 * 4 + 1 - (count - 1 - n);
  return { period: `${Math.floor(quarter / 4)}-Q${(quarter % 4) + 1}`, value: n === count - 1 ? last : 1 + n / 10 };
});
const withLines = (each = yearly(0.68)) => JUNE_2026.map((i) =>
  i.id === 'gdp' ? { ...i, lineHistory: yearly(2.14) } : i.id === 'gdpPerCapita' ? { ...i, lineHistory: each } : i);

it('draws output and output per person as two lines from three years back, says which is which, and credits the ABS', () => {
  render(<EconomyReport read={readEconomy(withLines())} today="2026-12-15" />);
  const lead = screen.getByRole('region', { name: 'Output' });
  const chart = lead.querySelector('[role=img]')!;
  expect(chart.getAttribute('aria-label')).toMatch(/^Output from \+1\.0% in June quarter 2023 to \+2\.1% in June quarter 2026\. Per person from .* to \+0\.7% in June quarter 2026/);
  expect(within(lead).getByRole('list', { name: 'The lines in the chart' }).textContent).toBe('Output+2.1%Per person+0.7%');
  expect(lead.querySelector('figcaption')?.textContent).toMatch(/^Lyra's chart from ABS data · .+, Jun qtr 2026$/);
  // Three years is all it has, so there is no longer period to offer.
  expect(within(lead).getAllByRole('radio').map((option) => option.textContent)).toEqual(['1Y', '3Y']);
  fireEvent.click(within(lead).getByRole('radio', { name: '1Y' }));
  expect(lead.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('in June quarter 2025 to');
  // The two tiles have the same lines, and their card says once how far back they go.
  expect(tile('GDP growth').getAttribute('aria-label')).toBe('GDP growth +2.1%, Year to Jun qtr 2026, line from Jun qtr 2023');
  expect(card('Growth').textContent).toContain('Lines show 3 years');
});

it('draws no lead chart, and no tile line, from a year\'s growth that has only its quarters, and says when a line is short', () => {
  render(<EconomyReport read={readEconomy(withLines([]))} today="2026-12-15" />);
  expect(screen.getByRole('region', { name: 'Output' }).querySelector('[role=img]')).toBeNull();
  expect(tile('GDP per person').querySelector('svg')).toBeNull();
  expect(tile('GDP growth').querySelector('svg')).not.toBeNull();
  // Unemployment's fixture has eight months, so its card does not promise three years.
  expect(card('Jobs and pay').textContent).toContain('Lines show up to 3 years');
  expect(card('Households').textContent).not.toContain('Lines show');
});

it.each([
  [1.9, 0.5, 'Output grew 1.9%, and 0.5% per person.'],
  [0.9, -0.3, 'Output grew 0.9%, but fell 0.3% per person.'],
  [0.9, 0, 'Output grew 0.9%, but was flat per person.'],
  [-0.3, -1.7, 'Output fell 0.3%, and 1.7% per person.'],
  [0, -1.4, 'Output was flat, but fell 1.4% per person.'],
  [0, 0, 'Output was flat, in total and per person.'],
])('words output of %s and %s per person as "%s"', (total, each, said) => {
  expect(findingWords(total, each)).toBe(said);
});

it('closes with the Chart Pack, what changed, and a source line to how to read the figures', () => {
  // Each row compares a figure with the reading before it, so it needs at least two readings.
  const withHistory = JUNE_2026.map((i) => i.id === 'cpi'
    ? { ...i, history: [{ period: '2026-08', value: 4.0 }, { period: '2026-09', value: 4.3 }] }
    : i.id === 'gdp' ? { ...i, history: [{ period: '2026-Q1', value: 0.3 }, { period: '2026-Q2', value: 0.4 }] }
    : i.id === 'savingRatio' ? { ...i, history: [{ period: '2026-Q1', value: 6.4 }, { period: '2026-Q2', value: 6.5 }] } : i);
  // The dollar is read daily, so it is compared with a month before.
  const days = [{ period: '2026-11-17', value: 0.652 }, { period: '2026-12-17', value: 0.6603 }];
  const dollar = indicator('dollar', { agency: 'RBA', unit: 'usd', value: 0.6603, previous: 0.659, period: '2026-12-17', chartHistory: days });
  render(<EconomyReport read={{ ...readEconomy(withHistory), context: [dollar] }} today="2026-12-15" />);
  expect(screen.getByRole('heading', { name: "This month's Chart Pack" })).toBeTruthy();
  expect(screen.getByText('RBA · released 9 Dec 2026 · 110 charts')).toBeTruthy();
  expect(screen.getByText('Next pack due 10 Feb 2027')).toBeTruthy();
  expect(screen.getByText('Read in Lyra', { selector: 'a' }).getAttribute('href')).toBe('/economy/chart-pack');
  const pdf = screen.getByText('RBA PDF', { selector: 'a' });
  expect(pdf.getAttribute('href')).toBe(CHART_PACK_PDF);
  expect(pdf.getAttribute('target')).toBe('_blank');
  const changed = within(screen.getByRole('region', { name: 'What changed since the last figures' }));
  // The drawing's rows in its order: the figure, what it was, what it is and how far it moved. The cash rate has no
  // reading before it here, so it has no row.
  expect(changed.getAllByRole('listitem').map((row) => row.textContent)).toEqual([
    'InflationSep · was 4.0%4.3%+0.3 pts',
    'GDP growth in the quarterJun qtr · was 0.3%+0.4%+0.1 pts',
    'UnemploymentSep4.7%No change',
    'Household savingJun qtr · was 6.4%6.5%+0.1 pts',
    'The dollar17 Dec · was US$0.65 on 17 NovUS$0.66+1.3%',
  ]);
  // A rise can be good news or bad, so no move is green or red.
  expect(screen.getByRole('region', { name: 'What changed since the last figures' }).querySelector('[class*="text-positive"], [class*="text-negative"]')).toBeNull();
  // The comparison is Lyra's, and the page says so: the RBA publishes charts only.
  expect(document.body.textContent).toContain("Lyra's comparison of each figure with the one before it, not the RBA's words");
  expect(screen.getByText('How to read these', { selector: 'a' }).getAttribute('href')).toBe('/economy/how-to-read');
  expect(document.body.textContent).not.toContain('What these figures mean');
});

it('opens the figure that carries a verdict from a Simple-mode link, and forgets the link on close', () => {
  window.history.replaceState(null, '', '/economy#jobs');
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  expect(dialog('Unemployment')).toBeTruthy();
  fireEvent.click(within(dialog('Unemployment')).getByLabelText('Close'));
  expect(window.location.hash).toBe('');
  expect(screen.queryByRole('dialog')).toBeNull();
  cleanup();
  window.history.replaceState(null, '', '/economy#living');
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  // The living question's first figure that is on screen: Income per person has no tile now, so it is What pay buys.
  const living = dialog('What pay buys');
  expect(living).toBeTruthy();
  expect(living.textContent).toContain('Related figures');
  fireEvent.click(within(living).getByText('What this means'));
  expect(living.textContent).toContain('Real income per person');
  expect(living.textContent).toContain('Hours worked');
});

it('opens each verdict\'s figure from a Simple-mode link: in the panel from 1280, as its own page under it', () => {
  const read = readEconomy(JUNE_2026);
  for (const [hash, name] of [['growth', 'GDP growth'], ['prices', 'Inflation'], ['jobs', 'Unemployment'], ['living', 'What pay buys']] as const) {
    at(1280);
    window.history.replaceState(null, '', `/economy#${hash}`);
    render(<EconomyReport read={read} today="2026-12-15" />);
    expect(dialog(name)).toBeTruthy();
    const href = tile(name).getAttribute('href');
    expect(href).toMatch(/^\/economy\/[A-Za-z0-9]+$/);
    cleanup();
    // Under 1280 the address is replaced by the figure's page, so Back returns to where the reader came from.
    at(375);
    window.history.replaceState(null, '', `/economy#${hash}`);
    render(<EconomyReport read={read} today="2026-12-15" />);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(router.replace).toHaveBeenLastCalledWith(href);
    cleanup();
  }
  expect(router.push).not.toHaveBeenCalled();
});

it('makes every tile a link to its figure\'s page, which opens the right panel only from 1280 and only on a plain click', () => {
  at(375);
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  expect(tile('Inflation').getAttribute('href')).toBe('/economy/cpi');
  expect(tiles().map((a) => a.getAttribute('href')).every((href) => /^\/economy\/[A-Za-z0-9]+$/.test(href ?? ''))).toBe(true);
  expect(screen.queryByRole('dialog')).toBeNull();
  cleanup();
  at(1280);
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  // A click with a key held opens the page in a new tab, as the browser does: the panel stays shut.
  fireEvent.click(tile('Inflation'), { ctrlKey: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(tile('Inflation'));
  expect(dialog('Inflation')).toBeTruthy();
});

it('opens a related figure from the panel in its place, and links each one to its own page', () => {
  render(<EconomyReport read={readEconomy(JUNE_2026)} today="2026-12-15" />);
  fireEvent.click(tile('Unemployment'));
  const fold = within(dialog('Unemployment')).getByText('What this means').closest('details')!;
  const rows = [...fold.querySelectorAll<HTMLAnchorElement>('a[href^="/economy/"]')];
  expect(rows.length).toBeGreaterThan(0);
  // The figure whose detail this is stays a plain row.
  expect(rows.map((a) => a.getAttribute('href'))).not.toContain('/economy/unemployment');
  const underemployment = rows.find((a) => a.textContent?.includes('Underemployment'))!;
  expect(underemployment.getAttribute('href')).toBe('/economy/underemployment');
  fireEvent.click(underemployment);
  expect(dialog('Underemployment')).toBeTruthy();
  expect(screen.queryByLabelText('Unemployment', { selector: '[role=dialog]' })).toBeNull();
});

it('starts a related figure afresh in the panel: its own chart range, rows folded, at the top, on Close', () => {
  const history = Array.from({ length: 37 }, (_, n) => ({
    period: new Date(Date.UTC(2023, 8 + n, 1)).toISOString().slice(0, 7),
    value: 4 + n / 100,
  }));
  const long = new Set(['unemployment', 'underemployment']);
  render(<EconomyReport read={readEconomy(JUNE_2026.map((i) => long.has(i.id) ? { ...i, history: history.slice(-8), chartHistory: history } : i))} today="2026-12-15" />);
  fireEvent.click(tile('Unemployment'));
  const first = dialog('Unemployment');
  fireEvent.click(within(first).getByText('1Y'));
  expect(first.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('September 2025');
  const fold = within(first).getByText('What this means').closest('details')!;
  fireEvent.click(within(first).getByText('What this means'));
  expect(fold.open).toBe(true);
  first.scrollTop = 600;
  fireEvent.click([...fold.querySelectorAll('a')].find((a) => a.textContent?.includes('Underemployment'))!);
  const next = dialog('Underemployment');
  // The panel itself stays: it is not closed and opened again.
  expect(next).toBe(first);
  expect(next.querySelector('[role=img]')?.getAttribute('aria-label')).toContain('September 2023');
  expect([...next.querySelectorAll('details')].some((d) => d.open)).toBe(false);
  expect(next.scrollTop).toBe(0);
  expect(document.activeElement).toBe(within(next).getByLabelText('Close'));
});
