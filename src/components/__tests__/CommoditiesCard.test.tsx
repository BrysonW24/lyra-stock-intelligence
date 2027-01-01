// @vitest-environment jsdom
/**
 * Commodities as explore-commodities-v3.html draws it. A material with a daily price is a tile: its name, the
 * month's change, a line, the price and the move since the close before. One with a monthly average is a row that
 * says so, and one with neither is a row with where it comes from. Every figure is one Lyra holds, with its day.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommoditiesCard, CommoditiesFailed, CommodityOpened, type ExposedRow } from '@/components/CommoditiesCard';
import { COMMODITIES, commodityBySlug, commoditySlug } from '@/lib/commodities';
import type { CommodityPrice } from '@/lib/world/commodity-prices';
import type { ClosesLine } from '@/lib/world/line-span';
import type { MonthlyPrices } from '@/lib/world/monthly-prices';
import { bareDollars } from '../../../tests/setup/bare-dollars';

vi.mock('next/link', () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const FIGURE = /\$\s?\d|[+-]\d+(\.\d+)?%/;
const tiles = () => within(screen.getByRole('list', { name: 'Materials with a daily price' })).getAllByRole('listitem');
const tileOf = (name: string) => tiles().find((li) => within(li).queryByText(name))!;
const rowsOf = (card: string) => within(screen.getByRole('region', { name: card })).getAllByRole('listitem');
const rowOf = (card: string, name: string) => rowsOf(card).find((li) => within(li).queryByText(name))!;
/** What the server hands the page when gold and crude oil are the recorded futures. */
const PRICES: Record<string, CommodityPrice> = {
  Gold: { price: 4545, dayPct: 1, session: '2026-12-23', per: 'troy ounce' },
  'Crude oil': { price: 58.5, dayPct: -2.5, session: '2026-12-23', per: 'barrel' },
};
/** 126 days in a row, 20 Aug to 23 Dec 2026: more than three months, so every period is offered. */
const DAYS = Array.from({ length: 126 }, (_, place) => new Date(Date.parse('2026-08-20T00:00:00Z') + place * 86_400_000).toISOString().slice(0, 10));
const LINES: Record<string, ClosesLine> = {
  // 4,252 on 20 Aug, 4,318 on 22 Sep, 4,440 on 22 Nov, 4,500 on 22 Dec and 4,545 at the last close.
  Gold: { days: DAYS, closes: DAYS.map((_, place) => (place === 125 ? 4545 : 4500 - (124 - place) * 2)) },
  // 63.00 on 22 Nov, 60.00 on 22 Dec and 58.50 at the last close.
  'Crude oil': { days: DAYS, closes: DAYS.map((_, place) => (place === 125 ? 58.5 : 60 + (124 - place) * 0.1)) },
};
const MONTHLY: MonthlyPrices = {
  status: 'ok',
  prices: {
    Nickel: { price: 15645.92, monthPct: 1.36, month: '2026-11', per: 'tonne' },
    Uranium: { price: 73.2, monthPct: null, month: '2026-11', per: 'pound' },
    'Rare earths': { price: 8739.43, monthPct: -1.75, month: '2026-11', per: 'tonne', product: 'rare earth carbonate' },
  },
};
const copper = COMMODITIES.find((c) => c.name === 'Copper')!;
const gold = COMMODITIES.find((c) => c.name === 'Gold')!;

/** A laptop from 1280 wide, or a phone: what the page asks before it opens a chart beside the list. */
const screenIs = (laptop: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: laptop && query.includes('1280'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
/** Presses a link and says whether the page took the press for itself. The press never leaves the page: jsdom cannot. */
function press(link: Element, keys: { metaKey?: boolean } = {}): boolean {
  let taken = false;
  const hold = (event: Event) => {
    taken = event.defaultPrevented;
    event.preventDefault();
  };
  document.addEventListener('click', hold);
  fireEvent.click(link, keys);
  document.removeEventListener('click', hold);
  return taken;
}

describe('CommoditiesCard', () => {
  it('draws a material with a daily price as a tile: name, change over the line, the line, price and the move', () => {
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(screen.getByRole('heading', { name: `2 of ${COMMODITIES.length} have a daily price` })).toBeTruthy();
    expect(tiles()).toHaveLength(2);
    const goldTile = tileOf('Gold');
    // 4,440 a month back to 4,545 is +2.4%; the last close against the one before is +1.0%.
    expect(goldTile.querySelector('[data-tile-since]')!.textContent).toBe('+2.4%');
    expect(within(goldTile).getByText('US$4,545')).toBeTruthy();
    expect(goldTile.querySelector('[data-tile-day]')!.textContent).toBe('+1.0%');
    expect(goldTile.querySelector('svg [data-line]')!.getAttribute('data-line')).toBe('up');
    const oil = tileOf('Crude oil');
    expect(oil.querySelector('[data-tile-since]')!.textContent).toBe('-7.1%');
    expect(within(oil).getByText('US$58.50')).toBeTruthy();
    expect(oil.querySelector('[data-tile-day]')!.textContent).toBe('-2.5%');
    expect(oil.querySelector('svg [data-line]')!.getAttribute('data-line')).toBe('down');
    expect(bareDollars(document.body)).toEqual([]);
  });

  it('says once what days the lines run and what scale they share, and whose prices they are', () => {
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(screen.getByText('Lines run 22 Nov to Wed 23 Dec.')).toBeTruthy();
    expect(screen.getByText('The last figure is the move since the close before.')).toBeTruthy();
    expect(screen.getByText('Every chart runs from -10% to +5%.')).toBeTruthy();
    expect(screen.getByText(/^Prices: Yahoo Finance futures, in US dollars, at the close Wed 23 Dec · Source countries are reference data/)).toBeTruthy();
    // The days are said once for the card, so no tile repeats them.
    expect(document.querySelector('[data-line-days]')).toBeNull();
  });

  it('gives each line its own days where they do not start together', () => {
    render(<CommoditiesCard prices={PRICES} lines={{ ...LINES, 'Crude oil': { days: DAYS.slice(-10), closes: LINES['Crude oil']!.closes.slice(-10) } }} />);
    expect(screen.queryByText(/^Lines run/)).toBeNull();
    expect(tileOf('Gold').querySelector('[data-line-days]')!.textContent).toContain('22 Nov');
    expect(tileOf('Crude oil').querySelector('[data-line-days]')!.textContent).toContain('14 Dec');
  });

  it('opens a material from its tile, and tells a screen reader the price, its unit, its day and both moves', () => {
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    const link = within(tileOf('Gold')).getByRole('link');
    expect(link.getAttribute('href')).toBe('/commodities/gold');
    expect(link.getAttribute('aria-label')).toBe('Gold: US$4,545 per troy ounce at the close Wed 23 Dec, +1.0% since the close before, +2.4% since 22 Nov');
  });

  it('shows the price with no line and no change over a span where no closes were read for it', () => {
    render(<CommoditiesCard prices={PRICES} />);
    const goldTile = tileOf('Gold');
    expect(within(goldTile).getByText('US$4,545')).toBeTruthy();
    expect(goldTile.querySelector('svg')).toBeNull();
    expect(goldTile.querySelector('[data-tile-since]')).toBeNull();
    expect(screen.queryByText(/^Lines run/)).toBeNull();
    expect(screen.queryByText(/^Every chart runs/)).toBeNull();
  });

  it('shows the price alone when the move is not known, never +0.0%', () => {
    render(<CommoditiesCard prices={{ Gold: { ...PRICES.Gold!, dayPct: null } }} />);
    expect(within(tileOf('Gold')).getByText('US$4,545')).toBeTruthy();
    expect(tileOf('Gold').textContent).not.toMatch(/%/);
  });

  it('dates a price itself when its close is older than the day the source line gives', () => {
    render(<CommoditiesCard prices={{ ...PRICES, Gold: { ...PRICES.Gold!, session: '2026-12-22' } }} />);
    expect(screen.getByText(/at the close Wed 23 Dec/)).toBeTruthy();
    expect(tileOf('Gold').textContent).toContain('Close Tue 22 Dec');
    expect(tileOf('Crude oil').textContent).not.toContain('Close');
  });

  it('gives a monthly average as one: its month, no move beside it, and whose it is', () => {
    render(<CommoditiesCard prices={PRICES} monthly={MONTHLY} />);
    const card = 'Priced by the month';
    expect(rowsOf(card)).toHaveLength(3);
    expect(within(rowOf(card, 'Nickel')).getByText('US$15,646')).toBeTruthy();
    expect(rowOf(card, 'Nickel').textContent).toContain('November 2026 average, per tonne');
    expect(within(rowOf(card, 'Uranium')).getByText('US$73.20')).toBeTruthy();
    // A move over a month is not the move since the close before that the tiles give.
    for (const name of ['Nickel', 'Uranium', 'Rare earths']) expect(rowOf(card, name).textContent).not.toMatch(/%/);
    expect(rowOf(card, 'Rare earths').textContent).toContain('November 2026 average, per tonne of rare earth carbonate');
    expect(rowOf(card, 'Uranium').querySelector('a')!.getAttribute('href')).toBe('/commodities/uranium');
    expect(screen.getByText('An average for the month, in US dollars')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'International Monetary Fund, Primary Commodity Prices' }).getAttribute('href')).toBe('https://data.imf.org/en/datasets/IMF.RES:PCPS');
    // A monthly average is not a daily price, so the count over the tiles does not take it in.
    expect(screen.getByRole('heading', { name: `2 of ${COMMODITIES.length} have a daily price` })).toBeTruthy();
    expect(rowsOf('No price yet')).toHaveLength(COMMODITIES.length - 5);
  });

  it('with no price at all: every material is a row with where it comes from, and no figure is shown', () => {
    const { container } = render(<CommoditiesCard />);
    expect(screen.queryByRole('region', { name: 'Daily prices' })).toBeNull();
    expect(rowsOf('No price yet')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: `Show all ${COMMODITIES.length}` }));
    expect(rowsOf('No price yet')).toHaveLength(COMMODITIES.length);
    for (const c of COMMODITIES) {
      expect(screen.getByText(c.name)).toBeTruthy();
      expect(screen.getAllByText(c.from).length).toBeGreaterThan(0);
    }
    expect(screen.queryByRole('button', { name: /Show all/ })).toBeNull();
    expect(container.textContent).not.toMatch(FIGURE);
    expect(container.querySelector('[data-beside]')).toBeNull();
  });

  it('says the monthly averages did not load, and shows no figure for them', () => {
    render(<CommoditiesCard prices={PRICES} monthly={{ status: 'failed' }} />);
    expect(screen.getByText('Monthly averages did not load.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Show all/ }));
    expect(rowOf('No price yet', 'Uranium').textContent).not.toMatch(FIGURE);
  });

  it("leads with the drawing's order, each row opening its own page", () => {
    render(<CommoditiesCard />);
    const lead = ['Gold', 'Crude oil', 'Copper', 'Uranium', 'Natural gas'];
    expect(rowsOf('No price yet').map((li) => li.querySelector('a')?.getAttribute('href'))).toEqual(lead.map((name) => `/commodities/${commoditySlug(name)}`));
    for (const c of COMMODITIES) expect(commodityBySlug(commoditySlug(c.name))).toBe(c);
    expect(commodityBySlug('Crude-Oil')?.name).toBe('Crude oil');
    expect(commodityBySlug('unobtainium')).toBeUndefined();
  });

  it('narrows the tiles, the rows and the count with the chips, and keeps the biggest move of them all', () => {
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    const biggest = () => within(screen.getByRole('region', { name: 'Biggest move' })).getByText(/^Crude oil · /);
    expect(biggest()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Metals' }));
    const metals = COMMODITIES.filter((c) => !['Crude oil', 'Natural gas', 'Uranium'].includes(c.name)).length;
    expect(screen.getByRole('heading', { name: `1 of ${metals} has a daily price` })).toBeTruthy();
    expect(tiles().map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual(['/commodities/gold']);
    // The finding is of every material, so it does not change to gold's.
    expect(biggest()).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Energy' }));
    expect(screen.getByRole('heading', { name: '1 of 3 has a daily price' })).toBeTruthy();
    expect(tiles().map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual(['/commodities/crude-oil']);
    expect(rowsOf('No price yet').map((li) => li.querySelector('a')!.getAttribute('href'))).toEqual(['/commodities/uranium', '/commodities/natural-gas']);
    fireEvent.click(screen.getByRole('button', { name: 'AI build-out' }));
    const ai = COMMODITIES.filter((c) => c.ai).length;
    if (ai > 5) fireEvent.click(screen.getByRole('button', { name: `Show all ${ai}` }));
    expect(rowsOf('No price yet')).toHaveLength(ai);
  });
});

describe('the chart beside the list, from 1280 wide', () => {
  const beside = () => document.querySelector('[data-beside]')!;

  it('starts on the first material with a line, named, with a button to its page', () => {
    screenIs(true);
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(beside().getAttribute('data-beside')).toBe('Gold');
    // Hidden under 1280: there a tile opens the page, which draws the same chart.
    expect(beside().className).toMatch(/(^| )hidden( |$)/);
    expect(beside().className).toMatch(/(^| )xl:grid( |$)/);
    expect(within(beside() as HTMLElement).getByText('Gold, price per troy ounce')).toBeTruthy();
    expect(within(beside() as HTMLElement).getByRole('img', { name: 'Gold, from US$4,318 on Tue 22 Sep to US$4,545 on Wed 23 Dec' })).toBeTruthy();
    expect(within(beside() as HTMLElement).getByRole('link', { name: 'Open gold' }).getAttribute('href')).toBe('/commodities/gold');
    expect(tileOf('Gold').querySelector('a')!.getAttribute('data-picked')).toBe('true');
    expect(tileOf('Gold').querySelector('a')!.getAttribute('aria-current')).toBe('true');
    expect(tileOf('Crude oil').querySelector('a')!.hasAttribute('data-picked')).toBe(false);
  });

  it('marks no tile as the one showing on a phone, where no chart is beside the list', () => {
    screenIs(false);
    const { unmount } = render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(document.querySelector('[data-picked]')).toBeNull();
    expect(document.querySelector('[aria-current]')).toBeNull();
    unmount();
    // An old webview with no way to ask its width reads as a phone.
    vi.stubGlobal('matchMedia', undefined);
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(document.querySelector('[aria-current]')).toBeNull();
  });

  it('on a laptop a tile puts its chart beside the list and stays on the page', () => {
    screenIs(true);
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    expect(press(within(tileOf('Crude oil')).getByRole('link'))).toBe(true);
    expect(beside().getAttribute('data-beside')).toBe('Crude oil');
    expect(within(beside() as HTMLElement).getByText('Crude oil, price per barrel')).toBeTruthy();
    expect(tileOf('Crude oil').querySelector('a')!.getAttribute('data-picked')).toBe('true');
    expect(tileOf('Gold').querySelector('a')!.hasAttribute('data-picked')).toBe(false);
  });

  it('leaves the press to the browser on a phone, with a key held, and for a material with no line', () => {
    screenIs(false);
    render(<CommoditiesCard prices={PRICES} lines={{ Gold: LINES.Gold! }} monthly={MONTHLY} />);
    expect(press(within(tileOf('Gold')).getByRole('link'))).toBe(false);
    screenIs(true);
    expect(press(within(tileOf('Gold')).getByRole('link'))).toBe(true);
    // A new tab is the browser's to open.
    expect(press(within(tileOf('Gold')).getByRole('link'), { metaKey: true })).toBe(false);
    // Crude oil has a price and no line here, and uranium a monthly average: neither has a chart to put beside the list.
    expect(press(within(tileOf('Crude oil')).getByRole('link'))).toBe(false);
    expect(press(within(rowOf('Priced by the month', 'Uranium')).getByRole('link'))).toBe(false);
    expect(beside().getAttribute('data-beside')).toBe('Gold');
  });

  it('follows the chips: the chart is of a material still listed', () => {
    render(<CommoditiesCard prices={PRICES} lines={LINES} />);
    fireEvent.click(screen.getByRole('button', { name: 'Energy' }));
    expect(beside().getAttribute('data-beside')).toBe('Crude oil');
  });
});

describe('a commodity opened', () => {
  const company = (symbol: string, over: Partial<ExposedRow> = {}): ExposedRow => ({ symbol, company: `Example ${symbol} · Grid equipment`, price: '$10.00', move: '+1.2%', tone: 'up', ...over });

  it('with no price: says so in one notice, with how many have one, and still shows where it comes from', () => {
    const { container } = render(<CommodityOpened commodity={copper} daily={2} companies={[]} />);
    const notice = within(screen.getByRole('status'));
    expect(notice.getByText('No price for copper yet.')).toBeTruthy();
    expect(notice.getByText(`Lyra records a daily price for 2 of ${COMMODITIES.length}.`)).toBeTruthy();
    expect(within(screen.getByRole('list', { name: 'Source countries' })).getAllByRole('listitem').map((li) => li.textContent)).toEqual(copper.from.split(' · '));
    expect(screen.getByRole('link', { name: 'Tied to the AI build-out' }).getAttribute('href')).toBe('/supply-chain');
    expect(container.textContent).not.toMatch(FIGURE);
    expect(screen.queryByText('Scanned companies exposed')).toBeNull();
    expect(screen.getByText(/^The line under the name is sample commentary · Source countries are reference data/)).toBeTruthy();
  });

  it('with no price anywhere, the notice does not count what Lyra records', () => {
    render(<CommodityOpened commodity={copper} companies={[]} />);
    expect(screen.getByText('No price for copper yet.')).toBeTruthy();
    expect(screen.queryByText(/^Lyra records/)).toBeNull();
  });

  it('with a recorded price: the price in its unit, the move and the day of the close', () => {
    render(<CommodityOpened commodity={gold} price={PRICES.Gold} companies={[]} />);
    expect(screen.getByText('Price per troy ounce')).toBeTruthy();
    expect(screen.getByText('US$4,545')).toBeTruthy();
    expect(screen.getByText('+1.0% since the close before')).toBeTruthy();
    expect(screen.queryByText(/on the day/)).toBeNull();
    expect(screen.getByText(/At the close Wed 23 Dec/)).toBeTruthy();
    expect(screen.queryByText(/^No price for/)).toBeNull();
    // Gold is not tied to the build-out, so the row is left out.
    expect(screen.queryByText('Tied to the AI build-out')).toBeNull();
    // No closes were read for it, so no chart is drawn and no period is offered.
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByRole('radiogroup')).toBeNull();
  });

  it('draws its closes over three months first, in percent from the start, with the days along the foot', () => {
    render(<CommodityOpened commodity={gold} price={PRICES.Gold} line={LINES.Gold} companies={[]} />);
    // The close before was 4,500, so the day's move is said in dollars too.
    expect(screen.getByText('+US$45.00 (+1.0%) since the close before')).toBeTruthy();
    const periods = within(screen.getByRole('radiogroup', { name: 'Period for Gold' }));
    expect(periods.getAllByRole('radio').map((radio) => radio.textContent)).toEqual(['1M', '3M', 'Max']);
    expect(periods.getByRole('radio', { name: '3M' }).getAttribute('aria-checked')).toBe('true');
    expect(screen.getByRole('img', { name: 'Gold, from US$4,318 on Tue 22 Sep to US$4,545 on Wed 23 Dec' })).toBeTruthy();
    // 4,318 to 4,545 is +5.3%, so the scale runs from 0% to +6%.
    for (const mark of ['+6%', '+4%', '+2%', '0%']) expect(screen.getByText(mark)).toBeTruthy();
    for (const day of ['22 Sep', '7 Nov', '23 Dec']) expect(screen.getByText(day)).toBeTruthy();
  });

  it('changes the period with the switch', () => {
    render(<CommodityOpened commodity={gold} price={PRICES.Gold} line={LINES.Gold} companies={[]} />);
    fireEvent.click(screen.getByRole('radio', { name: '1M' }));
    expect(screen.getByRole('img', { name: 'Gold, from US$4,440 on Sun 22 Nov to US$4,545 on Wed 23 Dec' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Max' }));
    expect(screen.getByRole('img', { name: 'Gold, from US$4,252 on Thu 20 Aug to US$4,545 on Wed 23 Dec' })).toBeTruthy();
  });

  it('draws all of a record shorter than a month, and offers no period it does not hold', () => {
    render(<CommodityOpened commodity={gold} price={PRICES.Gold} line={{ days: DAYS.slice(-20), closes: LINES.Gold!.closes.slice(-20) }} companies={[]} />);
    expect(screen.queryByRole('radiogroup')).toBeNull();
    expect(screen.getByRole('img', { name: 'Gold, from US$4,464 on Fri 4 Dec to US$4,545 on Wed 23 Dec' })).toBeTruthy();
  });

  it('says the move as a percent alone where the line does not end on the price shown', () => {
    render(<CommodityOpened commodity={gold} price={{ ...PRICES.Gold!, price: 4550 }} line={LINES.Gold} companies={[]} />);
    expect(screen.getByText('+1.0% since the close before')).toBeTruthy();
  });

  it('with a monthly average: its unit, its product, its month, the month it is compared with, and a link to the source', () => {
    const material = (name: string) => COMMODITIES.find((c) => c.name === name)!;
    render(<CommodityOpened commodity={material('Rare earths')} monthly={MONTHLY} companies={[]} />);
    expect(screen.getByText('Price per tonne of rare earth carbonate')).toBeTruthy();
    expect(screen.getByText('US$8,739')).toBeTruthy();
    expect(screen.getByText('-1.8% on October')).toBeTruthy();
    expect(screen.getByText('US dollars · Average for November 2026')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'International Monetary Fund, Primary Commodity Prices' }).getAttribute('href')).toBe('https://data.imf.org/en/datasets/IMF.RES:PCPS');
    expect(screen.queryByText(/close|on the day/)).toBeNull();
  });

  it('compares January with December', () => {
    const january: MonthlyPrices = { status: 'ok', prices: { Nickel: { price: 15000, monthPct: 2, month: '2027-01', per: 'tonne' } } };
    render(<CommodityOpened commodity={COMMODITIES.find((c) => c.name === 'Nickel')!} monthly={january} companies={[]} />);
    expect(screen.getByText('+2.0% on December')).toBeTruthy();
  });

  it('says a monthly price did not load only where there is one to load', () => {
    render(<CommodityOpened commodity={COMMODITIES.find((c) => c.name === 'Nickel')!} monthly={{ status: 'failed' }} companies={[]} />);
    expect(screen.getByText('The monthly price did not load.')).toBeTruthy();
    cleanup();
    render(<CommodityOpened commodity={copper} monthly={{ status: 'failed' }} companies={[]} />);
    expect(screen.getByText('No price for copper yet.')).toBeTruthy();
  });

  it('lists the scanned companies exposed, each leading with its price and move and opening its ticker page', () => {
    render(<CommodityOpened commodity={copper} companies={[company('AAA'), company('BBB', { move: undefined, tone: 'flat' })]} />);
    const list = within(screen.getByRole('region', { name: 'Scanned companies exposed' }));
    const [first, second] = list.getAllByRole('listitem');
    expect(within(first!).getByText('$10.00')).toBeTruthy();
    // The move carries the colour and the price stays in ink, as in every other row.
    expect(within(first!).getByText('+1.2%').className).toContain('text-positive');
    expect(within(first!).getByText('$10.00').className).toContain('text-ink');
    expect(within(first!).getByRole('link').getAttribute('href')).toBe('/tickers/AAA');
    // A move that was not read is left out, never written as +0.0%.
    expect(second!.textContent).not.toMatch(/%/);
    expect(screen.getByText(/not from filings/)).toBeTruthy();
  });

  it('shows five companies, then every one on Show all', () => {
    const many = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF', 'GGG'].map((symbol) => company(symbol));
    render(<CommodityOpened commodity={copper} companies={many} />);
    const list = () => within(screen.getByRole('region', { name: 'Scanned companies exposed' })).getAllByRole('listitem');
    expect(list()).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all 7' }));
    expect(list()).toHaveLength(7);
  });

  it('says so when the scan could not be read, in place of an empty list', () => {
    render(<CommodityOpened commodity={copper} companies={[]} scanUnread />);
    expect(screen.getByText('Scanned companies did not load.')).toBeTruthy();
  });
});

describe('the page did not load', () => {
  it('shows one notice and Try again, and nothing that could be out of date', () => {
    const { container } = render(<CommoditiesFailed />);
    expect(within(screen.getByRole('alert')).getByText('This page did not load.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
    for (const c of COMMODITIES) expect(screen.queryByText(c.name)).toBeNull();
    expect(container.textContent).not.toMatch(FIGURE);
    expect(container.textContent).toContain('Prices: Yahoo Finance, recorded by Lyra');
  });
});
