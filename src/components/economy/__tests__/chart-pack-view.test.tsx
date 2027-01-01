// @vitest-environment jsdom
/** The RBA Chart Pack as economy-chart-pack-v3.html draws it: the count, a tile a section, the RBA-only ones, and a section opened. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChartPackView } from '@/components/economy/ChartPackView';
import { PackSections } from '@/components/economy/PackSections';
import { dataFrom, packTotals } from '@/components/economy/pack-words';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { CHART_PACK } from '@/lib/economy/chart-pack-map';
import { readEconomy } from '@/lib/economy/read';
import { CONTEXT_SERIES } from '@/lib/economy/series';

vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), replace: vi.fn() }) }));

afterEach(cleanup);

/** The June figures, and a reading for each of the rates and the dollar the fixture leaves out. */
const FIGURES = [...JUNE_2026, ...CONTEXT_SERIES.filter(({ id }) => !JUNE_2026.some((i) => i.id === id)).map(({ id }) => indicator(id, { value: 2, previous: 1.9, period: '2026-09' }))];
const read = () => readEconomy(FIGURES);
const words = (node: Element) => (node.textContent ?? '').replace(/\s+/g, ' ');
const section = (slug: string) => CHART_PACK.find((s) => s.slug === slug)!;
const region = (name: string) => screen.getByRole('region', { name });
const sectionLinks = (node: Element) => [...node.querySelectorAll('a[href^="/economy/chart-pack?section="]')];
/** Every figure as a source that did not answer leaves it. */
const nothing = () => readEconomy(FIGURES.map((i) => indicator(i.id, { provenance: 'unavailable', agency: i.agency })));

describe('the list', () => {
  it('opens on how many of the charts Lyra draws, counted from the map, over one bar', () => {
    render(<ChartPackView read={read()} today="2026-12-18" />);
    const { drawn, total } = packTotals();
    expect([drawn, total]).toEqual([18, 110]);
    expect(screen.getByRole('heading', { level: 1, name: 'Chart Pack' })).toBeTruthy();
    expect(screen.getByText('RBA · released 9 Dec 2026')).toBeTruthy();
    const card = region('Drawn by Lyra');
    expect(words(card)).toContain('18 of 110');
    expect(words(card)).toContain('18 drawn by Lyra92 only at the RBA');
    expect(words(card)).toContain('Next pack10 Feb 2027');
    const bar = within(card).getByRole('img', { name: 'Lyra draws 18 of the 110 charts' });
    expect([...bar.children].map((part) => (part as HTMLElement).style.flexGrow)).toEqual(['18', '92']);
  });

  it('lists all 17 sections once: the nine it draws as tiles, the other eight as rows', () => {
    const { container } = render(<ChartPackView read={read()} today="2026-12-18" />);
    const [first, more, rest] = ['Sections', 'More sections', 'Only at the RBA'].map((name) => sectionLinks(region(name)));
    expect([first!.length, more!.length, rest!.length]).toEqual([4, 5, 8]);
    const links = sectionLinks(container);
    expect(new Set(links.map((link) => link.getAttribute('href'))).size).toBe(17);
    for (const link of links) expect(link.className).toMatch(/min-h-(11|\[52px\])/);
  });

  it('leads each section with a figure, which one it is, its period, and how many charts are drawn', () => {
    render(<ChartPackView read={read()} today="2026-12-18" />);
    const tile = (name: RegExp) => words(screen.getByRole('link', { name }));
    expect(tile(/^Australian Growth: GDP growth/)).toMatch(/^Australian Growth[+-]?\d+\.\d%GDP growth · 2 of 4Year to \w{3} qtr/);
    // The labour section opens on unemployment, as drawn, though the RBA lists wages first.
    expect(tile(/^Factors of Production and Labour Market: Unemployment/)).toMatch(/^Labour Market\d+\.\d%Unemployment · 5 of 8/);
    // The RBA's own chart is of its target; Lyra's line is the month's average, so the tile says so.
    expect(tile(/^Interest Rates: Average cash rate/)).toContain('Average cash rate · 3 of 18');
    expect(screen.queryByText('Not read')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('says why each section it draws nothing of is not drawn, and never calls free data private', () => {
    render(<ChartPackView read={read()} today="2026-12-18" />);
    const row = (name: string) => words(within(region('Only at the RBA')).getByText(name).closest('li')!);
    expect(row('World Economy')).toContain('12 charts · private data');
    expect(row('Business Sector')).toContain('10 charts · 2 on private data');
    expect(row('Regions and Industry')).toContain('4 charts · not drawn yet');
  });

  it('links to the RBA\'s PDF and its data notes, in a new tab, and says whose drawings these are', () => {
    const { container } = render(<ChartPackView read={read()} today="2026-12-18" />);
    const pdf = screen.getByRole('link', { name: 'Open the RBA PDF' });
    expect(pdf.getAttribute('href')).toBe('https://www.rba.gov.au/chart-pack/pdf/chart-pack.pdf');
    expect(pdf.getAttribute('target')).toBe('_blank');
    expect(screen.getByRole('link', { name: /Where the RBA says/ }).getAttribute('href')).toBe('https://www.rba.gov.au/chart-pack/data-availability.html');
    expect(words(container)).toContain('These are Lyra’s own drawings, not the RBA’s, and imply no endorsement by it.');
  });

  it('says a newer pack is due once the mapped edition has gone by', () => {
    const { container } = render(<ChartPackView read={read()} today="2027-02-11" />);
    expect(container.textContent).toContain('A newer pack');
    expect(container.textContent).not.toContain('Next pack');
  });

  it('keeps every tile open while the agencies are asked, with grey shapes for the figures', () => {
    const { container } = render(<PackSections reading today="2026-12-18" />);
    expect(screen.getByRole('status').textContent).toBe('Reading the latest ABS and RBA figures');
    expect(sectionLinks(container)).toHaveLength(9);
    expect(container.querySelectorAll('[data-skeleton]')).toHaveLength(18);
    expect(screen.getByRole('list', { name: 'Sections' }).getAttribute('aria-busy')).toBe('true');
    // Named by its own words, which say which figure is coming.
    expect(screen.getByRole('link', { name: /^Australian Growth ?GDP growth · 2 of 4$/ })).toBeTruthy();
    expect(words(container)).not.toMatch(/Not read|\d%/);
  });

  it('puts the figures in the same tiles, so a link the cursor is on is still there when they arrive', async () => {
    let arrive: (figures: ReturnType<typeof read>) => void = () => undefined;
    const asked = new Promise<ReturnType<typeof read>>((resolve) => { arrive = resolve; });
    // Inflation is held; the rest are still to come.
    const held = readEconomy(FIGURES.map((i) => (i.id === 'cpi' ? i : indicator(i.id, { provenance: 'unavailable', agency: i.agency }))));
    render(<ChartPackView read={held} asked={asked} today="2026-12-18" />);
    const growth = screen.getByRole('link', { name: /^Australian Growth/ });
    const inflation = screen.getByRole('link', { name: /^Australian Inflation/ });
    expect(growth.querySelectorAll('[data-skeleton]')).toHaveLength(2);
    expect(inflation.querySelector('[data-skeleton]')).toBeNull();
    expect(words(inflation)).toMatch(/\d\.\d%/);
    expect(region('Only at the RBA').querySelector('[data-skeleton]')).toBeNull();
    growth.focus();
    await act(async () => { arrive(read()); await asked; });
    expect(document.activeElement).toBe(growth);
    expect(growth.isConnected).toBe(true);
    expect(words(growth)).toMatch(/[+-]?\d\.\d%GDP growth · 2 of 4/);
    expect(document.querySelector('[data-skeleton]')).toBeNull();
    expect(screen.queryByText('Reading the latest ABS and RBA figures')).toBeNull();
  });

  it('says a figure was not read when the asking itself fails, and is not left waiting', async () => {
    const asked = Promise.reject(new Error('stopped'));
    render(<ChartPackView read={nothing()} asked={asked} today="2026-12-18" section="australian-inflation" />);
    expect(screen.getByRole('status').textContent).toBe('Reading the latest ABS and RBA figures');
    await act(async () => { await asked.catch(() => undefined); });
    expect(document.querySelector('[data-skeleton]')).toBeNull();
    expect(screen.getAllByText('The ABS did not answer just now.')).toHaveLength(2);
  });

  it('says one figure was not read on its own tile, with Try again, and shows the next one Lyra draws where there is one', () => {
    const some = readEconomy(FIGURES.map((i) => (i.id === 'savingRatio' || i.id === 'cpi' ? indicator(i.id, { provenance: 'unavailable' }) : i)));
    render(<PackSections read={some} today="2026-12-18" />);
    expect(words(screen.getByRole('link', { name: /^Household Sector/ }))).toContain('Not readHousehold saving · 1 of 8ABS figure, tried 18 Dec');
    expect(words(screen.getByRole('link', { name: /^Australian Inflation/ }))).toContain('Trimmed mean · 2 of 3');
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
  });

  it('with no figure read, says so once and still opens the RBA\'s own copy and every other section', () => {
    render(<ChartPackView read={nothing()} today="2026-12-18" />);
    expect(screen.getByRole('alert').textContent).toContain('The Chart Pack could not be read just now.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'RBA PDF' }).getAttribute('href')).toContain('chart-pack.pdf');
    expect(screen.queryByRole('region', { name: 'Sections' })).toBeNull();
    expect(words(region('Drawn by Lyra'))).toContain('18 of 110');
  });
});

describe('a section opened', () => {
  it('draws its charts with their credit, and lists the ones not drawn with whose data they use', () => {
    const { container } = render(<ChartPackView read={read()} today="2026-12-18" section="australian-inflation" />);
    expect(screen.getByRole('heading', { level: 1, name: 'Australian Inflation' })).toBeTruthy();
    expect(screen.getByText('2 of 3 charts drawn by Lyra')).toBeTruthy();
    expect(words(region('Inflation').querySelector('figcaption')!)).toMatch(/^Lyra's chart from ABS data · .+ · RBA chart: Consumer Price Inflation$/);
    // The RBA's chart has two more measures than the one Lyra holds.
    expect(words(region('Trimmed mean'))).toContain('The RBA’s chart has more lines than Lyra holds.');
    expect(words(region('1 chart Lyra does not draw yet'))).toContain('Tradable and Non-tradable InflationABS and RBA');
    expect(screen.queryByRole('region', { name: /cannot draw/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'See them at the RBA' }).getAttribute('href')).toBe('https://www.rba.gov.au/chart-pack/aus-inflation.html');
    expect(container.querySelector('[data-skeleton]')).toBeNull();
  });

  it('draws two charts in full and a row for each other figure, each opening its own page', () => {
    render(<ChartPackView read={read()} today="2026-12-18" section="factors-of-production-and-labour-market" />);
    expect(region('Unemployment').querySelector('figure')).toBeTruthy();
    expect(region('Wages').querySelector('figure')).toBeTruthy();
    const rows = region('5 more drawn by Lyra');
    expect(within(rows).getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['/economy/productivity', '/economy/participation', '/economy/jobsGrowth', '/economy/hoursWorked', '/economy/underemployment']);
    // A row does not name the RBA's chart, so what Lyra draws in its place is said under the rows.
    expect(words(rows)).toContain('Lyra does not hold unit labour costs, so it draws output per hour worked, a related measure.');
    expect(screen.getByRole('link', { name: 'View readings for Unemployment' }).getAttribute('href')).toBe('/economy/unemployment');
  });

  it('says a part of growth is a part of growth, in a chart and in a row', () => {
    render(<ChartPackView read={read()} today="2026-12-18" section="australian-growth" />);
    expect(words(region('Household spending'))).toMatch(/[+-]?\d\.\d pts of GDP growth · /);
    expect(words(region('4 more drawn by Lyra'))).toMatch(/Exports[+-]?\d\.\d pts of GDP growth · /);
  });

  it('sets the period of both charts with one switch', () => {
    const run = (last: number) => Array.from({ length: 49 }, (_, month) => ({ period: `${2022 + Math.floor((month + 5) / 12)}-${String(((month + 5) % 12) + 1).padStart(2, '0')}`, value: last - (48 - month) / 20 }));
    const long = readEconomy(FIGURES.map((i) => (i.id === 'cpi' || i.id === 'cpiTrimmed' ? { ...i, history: run(i.value), lineHistory: undefined, chartHistory: undefined } : i)));
    render(<ChartPackView read={long} today="2026-12-18" section="australian-inflation" />);
    const spans = screen.getAllByRole('radio');
    expect(spans.map((span) => span.textContent)).toEqual(['1Y', '3Y', 'Max']);
    const first = () => ['Inflation', 'Trimmed mean'].map((name) => within(region(name)).getByRole('img').getAttribute('aria-label'));
    expect(first().every((label) => / in June 2023 to /.test(label!))).toBe(true);
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(first().every((label) => / in June 2025 to /.test(label!))).toBe(true);
  });

  it('splits what it cannot draw from what it has not drawn, and names only the private owners', () => {
    render(<ChartPackView read={read()} today="2026-12-18" section="household-sector" />);
    expect(words(region('1 chart Lyra cannot draw'))).toBe('1 chart Lyra cannot drawIt uses private dataHousing PricesCotality');
    expect(words(region('6 charts Lyra does not draw yet'))).toContain('Private Dwelling InvestmentABS');
  });

  it('says a figure that was not read was not, and whose it is, with one Try again', () => {
    const missing = readEconomy(FIGURES.map((i) => (i.id === 'cashRate' ? indicator('cashRate', { provenance: 'unavailable', agency: 'RBA' }) : i)));
    render(<ChartPackView read={missing} today="2026-12-18" section="interest-rates" />);
    expect(words(region('Average cash rate'))).toContain('Not readThe RBA did not answer just now.');
    expect(screen.getAllByRole('button', { name: 'Try again' })).toHaveLength(1);
  });

  it('with nothing Lyra may draw, says whose data it is, points to the RBA, and keeps the names one tap down', () => {
    const { container } = render(<ChartPackView read={read()} today="2026-12-18" section="share-markets" />);
    expect(screen.getByText('0 of 2 charts drawn by Lyra')).toBeTruthy();
    expect(screen.getByText('Lyra cannot draw these 2 charts')).toBeTruthy();
    expect(screen.getByText('They use private data from Bloomberg')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'See them at the RBA' }).getAttribute('href')).toBe('https://www.rba.gov.au/chart-pack/share-markets.html');
    expect(container.querySelector('details')!.open).toBe(false);
    expect(words(container.querySelector('details')!)).toContain('Share Price Accumulation Indices');
  });

  it('never says a section with free data is out of reach', () => {
    render(<ChartPackView read={read()} today="2026-12-18" section="regions-and-industry" />);
    expect(screen.getByText('Lyra does not draw these 4 charts yet')).toBeTruthy();
    expect(screen.queryByText(/private data/)).toBeNull();
  });
});

it('names whose data a chart is built on in plain words', () => {
  expect(dataFrom(section('world-economy').charts)).toBe('CEIC Data and LSEG');
  expect(dataFrom([section('household-sector').charts[0]!])).toBe('ABS and RBA');
});
