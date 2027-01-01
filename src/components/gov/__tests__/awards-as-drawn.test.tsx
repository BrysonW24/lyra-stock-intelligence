// @vitest-environment jsdom
/** Government contracts as explore-awards-v3.html draws it: the money and its dates, who is winning, then every contract. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { againstSales, amountWithCode, contractLine, totalOf, usd, winnersOf } from '@/components/gov/award-figures';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import type { GovAward } from '@/lib/gov-awards';

const NOW = new Date('2026-12-24T06:34:00Z');
const award = (id: string, symbol: string, amountUsd: number, date: string, extra: Partial<GovAward> = {}): GovAward => ({
  id: `usa-${id}`, region: 'US', kind: 'contract', agency: 'Department of Defense', recipient: `${symbol} INC`, tickers: [symbol], theme: 'defence-drones',
  amount: usd(amountUsd).replace('US', ''), amountUsd, date, summary: `Power works ${id}. More of it.`, why: '',
  source: { name: 'USAspending', domain: 'usaspending.gov', url: `https://www.usaspending.gov/award/${id}` }, ...extra,
});
const AWARDS = [
  award('a', 'AMSC', 4_600_000, '2025-09-24', { theme: 'power-grid' }), award('b', 'AMSC', 400_000, '2026-04-13', { theme: 'power-grid' }),
  award('c', 'FEIM', 314_000, '2026-04-13'), award('d', 'UMAC', 6_000, '2026-08-27'), award('e', 'RCAT', 500, '2025-12-29'),
];
const THEMES = { 'defence-drones': 'Defence & Drones', 'power-grid': 'Power Grid', 'space-economy': 'Space Economy' };
const page = (extra: Partial<ComponentProps<typeof GovAwardsView>> = {}) =>
  <GovAwardsView awards={AWARDS} companies={{ AMSC: 'American Superconductor', FEIM: 'Frequency Electronics' }} themes={THEMES} watchThemes={Object.keys(THEMES)} readStatus="complete" fetchedAt={NOW.toISOString()} {...extra} />;
const show = (extra: Partial<ComponentProps<typeof GovAwardsView>> = {}) => render(page(extra));

/** Forty finished days ending on Wednesday 23 Dec, as /api/holdings/closes sends them, up 1% on the last. */
function closesOf() {
  const dates = Array.from({ length: 40 }, (_, at) => new Date(Date.parse('2026-12-23T00:00:00Z') - (39 - at) * 86_400_000).toISOString().slice(0, 10));
  return { dates, closes: dates.map((_, at) => (at === 39 ? 101 : 100)), lastDayFinished: true };
}
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const winners = () => screen.getByRole('region', { name: 'Who is winning them' });
const every = () => screen.getByRole('region', { name: 'Every contract' });
const listed = () => [...every().querySelectorAll<HTMLElement>('[data-award]')].map((row) => row.dataset.award);

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.history.replaceState(null, '');
});

describe('the money and its dates', () => {
  it('opens on the total, how many contracts and companies it is, and a dot for each on the day its work starts', () => {
    const { container } = show();
    const text = container.textContent!;
    expect(text).toContain('US$5.3M');
    expect(text).toContain('5 contracts · 4 companies');
    const line = screen.getByRole('img', { name: /by the day work starts/ });
    expect(line.querySelectorAll('[data-date-dot]')).toHaveLength(5);
    expect(line.getAttribute('aria-label')).toBe('5 contracts by the day work starts: AMSC 24 Sep 2025, RCAT 29 Dec 2025, AMSC 13 Apr 2026, FEIM 13 Apr 2026, UMAC 27 Aug 2026');
    expect(line.textContent).toBe('Sep 2025May 2026Dec 2026');
    // The total comes before who is winning and every contract, on a phone as on a laptop.
    const heads = [...container.querySelectorAll('h1, h2')].map((head) => head.textContent);
    expect(heads).toEqual(['Government contracts', 'Who is winning them', 'Every contract']);
  });

  it('says the total is each company\'s largest contracts, not all of them', () => {
    const { container } = show();
    expect(container.textContent).toContain("Each small company's 3 largest, active in the last two years.");
  });

  it('keeps conflicting amounts out of both totals and opens one disputed contract', () => {
    const first = award('a', 'AMSC', 5e6, '2026-09-20');
    const other = award('b', 'AMSC', 2e6, '2026-09-20');
    const rows = [first, { ...first, amountUsd: 4e6, amount: '$4M' }, first, other];
    expect(totalOf(rows)).toBe(2e6);
    expect(winnersOf([...rows].reverse())[0]?.total).toBe(2e6);
    show({ awards: rows });
    expect(listed()).toEqual(['usa-b', 'usa-a']);
    expect(screen.getByText(/Totals exclude conflicting amounts/)).toBeTruthy();
    fireEvent.click(within(every()).getByText('Conflicting amounts'));
    expect(screen.getByText('Conflicting amounts')).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/US\$[45]M/);
  });

  it('opens separate US records even when their short IDs coincide', () => {
    const first = award('a', 'AMSC', 5e6, '2026-09-20');
    const other = award('b', 'AMSC', 2e6, '2026-09-20', { id: first.id });
    show({ awards: [first, other] });
    expect(new Set(listed()).size).toBe(2);
    fireEvent.click(within(every()).getByText('US$2.0M'));
    expect(screen.getByRole('link', { name: /Open on USAspending/ }).getAttribute('href')).toBe(other.source.url);
  });

  it('withholds a row with neither an award id nor a source record', () => {
    const first = award('abc-unknown', 'AMSC', 5e6, '2026-09-20');
    const anonymous = { ...first, source: { ...first.source, url: 'https://www.usaspending.gov/' } };
    expect(totalOf([anonymous, anonymous])).toBeNull();
    expect(totalOf([anonymous, first])).toBe(5e6);
  });

  it('counts an identical award once, retains distinct contracts of the same size and dates the partial results', () => {
    const first = award('a', 'AMSC', 5e6, '2026-09-20');
    const second = award('b', 'AMSC', 5e6, '2026-09-20');
    const { container } = show({
      awards: [first, { ...first }, second], readStatus: 'partial', recipientsSucceeded: 24, recipientsQueried: 30,
      missingRecipients: ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', 'FFF'], fetchedAt: '2026-12-22T02:10:00Z', lastReadAt: '2026-12-23T09:10:00Z',
    });
    expect(container.textContent).toContain('US$10M');
    expect(container.textContent).toContain('24 of 30 company searches succeeded');
    expect(container.textContent).toContain('6 tickers without a result');
    expect(container.textContent).toContain('Oldest result');
    expect(container.textContent).toContain('Newest');
    expect(within(every()).getAllByRole('listitem')).toHaveLength(2);
  });

  it('gives a contract with no start date no dot and no made-up day', () => {
    show({ awards: [award('a', 'AMSC', 5e6, '1970-01-01')] });
    expect(screen.queryByRole('img', { name: /by the day work starts/ })).toBeNull();
    expect(every().textContent).toContain('Start date unavailable');
  });
});

describe('who is winning them', () => {
  it('leads each company with its price and move, then what its contracts come to and its theme', async () => {
    closesRead.mockResolvedValue({ AMSC: closesOf() });
    show();
    await settle();
    const [first, second] = within(winners()).getAllByRole('listitem').map((row) => row.textContent!);
    expect(first).toContain('AMSC');
    expect(first).toContain('American Superconductor');
    expect(first).toContain('US$101.00');
    expect(first).toContain('+1.0% Wed');
    expect(first).toContain('US$5.0M · 2 contracts');
    expect(first).toContain('Power Grid');
    expect(winners().textContent).toContain('Lines show 30 days');
    // A company whose price was not read says nothing of it, never nought.
    expect(second).toContain('FEIM');
    expect(second).not.toMatch(/US\$0|0\.0%/);
    expect(document.body.textContent).toContain('Prices: Yahoo Finance');
  });

  it('asks for prices by ticker alone, and says when they could not be read', async () => {
    show();
    expect(closesRead).toHaveBeenCalledWith('AMSC,FEIM,RCAT,UMAC', '1y');
    await settle();
    expect(winners().textContent).toContain('Prices could not be read just now.');
    // What failed is said first, Try again comes straight after it, then the rest of the companies.
    expect(winners().textContent).toContain('Prices could not be read just now.Try againShow all 4 companies');
    expect(winners().textContent).not.toContain('Lines show 30 days');
    expect(document.body.textContent).not.toContain('Prices: Yahoo Finance');
  });

  it('says only some prices could not be read when a company joins and its read fails, and never beside a price it has', async () => {
    closesRead.mockResolvedValueOnce({ AMSC: closesOf() });
    const { rerender } = show({ awards: AWARDS.slice(0, 2) });
    await settle();
    expect(winners().textContent).not.toContain('could not be read');
    rerender(page({ awards: AWARDS.slice(0, 3) }));
    await settle();
    expect(closesRead).toHaveBeenLastCalledWith('FEIM', '1y');
    expect(winners().textContent).toContain('Some prices could not be read just now.');
    expect(within(winners()).getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
    const opened = (at: number) => {
      fireEvent.click(within(winners()).getAllByRole('listitem')[at]!.querySelector('button')!);
      return screen.getByRole('region', { name: /'s contracts$/ }).textContent;
    };
    expect(opened(0)).not.toContain('could not be read');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(opened(1)).toContain('Prices could not be read just now.');
  });

  it('shows the three largest and offers the rest', () => {
    show();
    expect(within(winners()).getAllByRole('listitem')).toHaveLength(3);
    fireEvent.click(within(winners()).getByRole('button', { name: 'Show all 4 companies' }));
    expect(within(winners()).getAllByRole('listitem')).toHaveLength(4);
  });

  it('opens a company on its own contracts, one of those on its own view, and Back goes one step at a time', async () => {
    show({ stockPages: ['AMSC'] });
    fireEvent.click(within(winners()).getAllByRole('button')[0]!);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('American Superconductor');
    const card = screen.getByRole('region', { name: "AMSC's contracts" });
    expect(card.textContent).toContain('2 contracts · US$5.0M');
    expect(card.querySelectorAll('[data-date-dot]')).toHaveLength(2);
    expect(card.querySelector('a[href="/tickers/AMSC"]')!.textContent).toContain('Open the stock');
    expect([...document.querySelectorAll<HTMLElement>('[data-award]')].map((row) => row.dataset.award)).toEqual(['usa-a', 'usa-b']);
    fireEvent.click(document.querySelector<HTMLElement>('[data-award="usa-b"]')!);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Power works b');
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('American Superconductor');
    expect((document.activeElement as HTMLElement).dataset.award).toBe('usa-b');
    await waitFor(() => expect(window.history.state).toEqual({ lyraAward: 'company:AMSC' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Government contracts');
    expect(document.activeElement).toBe(within(winners()).getAllByRole('button')[0]);
    await waitFor(() => expect(window.history.state).toBeNull());
  });

  it('puts the cursor back on the company when the device goes back two steps at once', () => {
    show();
    fireEvent.click(within(winners()).getAllByRole('button')[0]!);
    fireEvent.click(document.querySelector<HTMLElement>('[data-award="usa-a"]')!);
    fireEvent(window, new PopStateEvent('popstate', { state: null }));
    expect(document.activeElement).toBe(within(winners()).getAllByRole('button')[0]);
  });

  it('links to no stock page Lyra does not have', () => {
    show();
    fireEvent.click(within(winners()).getAllByRole('button')[0]!);
    expect(document.querySelector('a[href^="/tickers/"]')).toBeNull();
    expect(document.body.textContent).not.toContain('Open the stock');
  });
});

describe('every contract', () => {
  it('starts with the largest, and Newest puts the latest start first', () => {
    show();
    expect(listed()).toEqual(['usa-a', 'usa-b', 'usa-c', 'usa-d']);
    fireEvent.click(within(every()).getByRole('radio', { name: 'Newest' }));
    expect(listed()[0]).toBe('usa-d');
    fireEvent.click(within(every()).getByRole('button', { name: 'Show all 5' }));
    expect(listed()).toHaveLength(5);
  });

  it('says a theme has none on record, and offers every contract again', () => {
    show();
    fireEvent.click(within(every()).getByRole('button', { name: 'Space' }));
    expect(every().textContent).toContain('No Space contracts on record');
    expect(listed()).toEqual([]);
    fireEvent.click(within(every()).getByRole('button', { name: 'Show all 5' }));
    expect(listed()).toHaveLength(5);
    expect(within(every()).getByRole('button', { name: 'All' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('never says a theme has none while companies are still being read', () => {
    show({ readStatus: 'partial', stillReading: true, recipientsSucceeded: 9, recipientsQueried: 30 });
    fireEvent.click(within(every()).getByRole('button', { name: 'Space' }));
    expect(every().textContent).toContain('No Space contracts read so far');
    expect(every().textContent).not.toContain('on record');
  });
});

describe('a contract opened', () => {
  const openLargest = () => fireEvent.click(document.querySelector<HTMLElement>('[data-award="usa-a"]')!);

  it('sets its amount against a year of the company\'s sales, and says whose figure that is and which year', () => {
    show({ awards: AWARDS.map((one) => ({ ...one, endDate: '2026-09-23' })), sales: { AMSC: { usd: 223_000_000, yearTo: '2026-03-31' } } });
    openLargest();
    const view = screen.getByRole('group', { name: 'Power works a' });
    expect(view.textContent).toContain('Against a year of its sales');
    expect(view.textContent).toContain('2% of US$223M');
    expect(view.querySelector<HTMLElement>('[data-range-fill]')!.style.width).toMatch(/^2\.\d%$|^2%$/);
    expect(view.textContent).toContain('Sales: company filings, year to 31 Mar 2026');
    // Then its company's other contracts, on the same line of days.
    expect(within(view).getByRole('region', { name: "AMSC's contracts" }).querySelectorAll('[data-date-dot]')).toHaveLength(2);
  });

  it('leaves the bar out where the record gives no end date, and says why', () => {
    show({ sales: { AMSC: { usd: 223_000_000, yearTo: '2026-03-31' } } });
    openLargest();
    const view = screen.getByRole('group', { name: 'Power works a' });
    expect(view.textContent).toContain('Its record does not give both a start and an end date, so it is not set against a year of sales.');
    expect(view.querySelector('[data-range-bar]')).toBeNull();
    expect(view.textContent).not.toContain('Sales:');
  });

  it('leaves the bar out where Lyra holds no sales, never guessed', () => {
    show();
    openLargest();
    expect(document.body.textContent).not.toContain('a year of its sales');
    expect(document.querySelector('[data-range-bar]')).toBeNull();
    expect(document.body.textContent).not.toContain('Sales:');
  });

  it('keeps the theme\'s whole name', () => {
    show();
    fireEvent.click(document.querySelector<HTMLElement>('[data-award="usa-c"]')!);
    expect(screen.getByText('Theme').nextElementSibling!.textContent).toBe('Defence & Drones');
  });
});

describe('the figures', () => {
  it('prints money short, and never as 1,000 of a unit', () => {
    expect([5_314_500, 5_000_000, 42_000_000, 1_400_000_000, 314_000, 999_700, 500, 999.9, -6_000].map(usd))
      .toEqual(['US$5.3M', 'US$5.0M', 'US$42M', 'US$1.4B', 'US$314K', 'US$1.0M', 'US$500', 'US$1K', '-US$6K']);
  });

  it('shows a company with one contract the same amount as the contract, whatever the feed rounded it to', () => {
    // The feed's own words: whole millions, whole thousands.
    const one = (id: string, symbol: string, amountUsd: number, amount: string) => award(id, symbol, amountUsd, '2026-04-13', { amount });
    const own = [one('m', 'AMSC', 2_500_000, '$3M'), one('n', 'FEIM', 1_480_000, '$1M'), one('o', 'UMAC', 999_600, '$1000K')];
    show({ awards: own });
    for (const amount of ['US$2.5M', 'US$1.5M', 'US$1.0M']) {
      expect(winners().textContent).toContain(`${amount} · 1 contract`);
      expect(within(every()).getByText(amount)).toBeTruthy();
    }
    expect(document.body.textContent).not.toMatch(/US\$3M|US\$1M|1000K/);
    // A row kept from before the exact amount was stored still shows the feed's words.
    expect(amountWithCode({ ...own[0]!, amountUsd: undefined })).toBe('US$3M');
  });

  it('says how many a finished search found where only the largest are listed', () => {
    show({ foundCounts: { AMSC: 48, FEIM: 1 } });
    expect(winners().textContent).toContain('US$5.0M · 2 largest of 48 contracts');
    expect(winners().textContent).toContain('US$314K · 1 contract');
    expect(document.body.textContent).not.toContain('may be missing');
    fireEvent.click(document.querySelector<HTMLElement>('[data-winners] li > button')!);
    expect(screen.getByRole('region', { name: "AMSC's contracts" }).textContent).toContain('2 largest of 48 contracts · US$5.0M in reported award amounts');
  });

  it('says on an opened company how many more contracts have nothing committed, and nothing where there are none', () => {
    show({ emptyCounts: { AMSC: 1, FEIM: 2 } });
    expect(document.body.textContent).not.toContain('nothing committed');
    const row = (symbol: string) => [...document.querySelectorAll<HTMLElement>('[data-winners] li > button')].find((each) => each.textContent!.includes(symbol))!;
    fireEvent.click(row('AMSC'));
    const card = screen.getByRole('region', { name: "AMSC's contracts" });
    expect(card.textContent).toContain('1 more contract has no positive committed amount on record.');
    expect(card.textContent).toContain('2 contracts · US$5.0M in reported award amounts');
    cleanup();
    show({ emptyCounts: { FEIM: 2 } });
    expect(document.body.textContent).not.toContain('nothing committed');
  });

  it('adds up what has an amount, and says nothing where nothing has', () => {
    const none = award('x', 'AMSC', 0, '2026-01-01', { amountUsd: null });
    expect(totalOf([AWARDS[0]!, none])).toBe(4_600_000);
    expect(totalOf([none])).toBeNull();
    // Rows kept from before the exact amount was stored carry only the short words.
    expect(totalOf([{ ...AWARDS[0]!, amountUsd: undefined, amount: '$5M' }])).toBe(5_000_000);
    expect(winnersOf([none, ...AWARDS]).map(({ symbol }) => symbol)).toEqual(['AMSC', 'FEIM', 'UMAC', 'RCAT']);
  });

  it('keeps a small share from reading as nought, and says one over a year of sales', () => {
    const sales = { usd: 1_000_000_000, yearTo: '2026-03-31' };
    const dated = { ...AWARDS[0]!, endDate: '2026-09-23' };
    expect(againstSales(dated, sales)!.words).toBe('Under 1% of US$1.0B');
    expect(againstSales(dated, { ...sales, usd: 2_300_000 })!.words).toBe('200% of US$2.3M');
    expect(againstSales(dated, { ...sales, usd: 0 })).toBeNull();
    expect(againstSales({ ...dated, amountUsd: null }, sales)).toBeNull();
    // No end, an end before the start, or no start: no period to state, so no comparison.
    for (const undated of [{}, { endDate: '2025-01-01' }, { date: '1970-01-01', endDate: '2026-09-23' }]) expect(againstSales({ ...AWARDS[0]!, ...undated }, sales)).toBeNull();
  });

  it('runs the line past the day it was read for work still to start, and names days on a short one', () => {
    const line = contractLine([award('a', 'AMSC', 1, '2026-06-24'), award('b', 'AMSC', 1, '2027-06-24')], '2026-12-24T00:00:00Z')!;
    expect(line.dots.map(({ at }) => at)).toEqual([0, 1]);
    expect(line.ticks.map(({ text }) => text)).toEqual(['Jun 2026', 'Dec 2026', 'Jun 2027']);
    const short = contractLine([award('a', 'AMSC', 1, '2026-12-24')], '2026-12-24T00:00:00Z')!;
    expect(short.dots.map(({ at }) => at)).toEqual([1]);
    expect(short.ticks.map(({ text }) => text)).toEqual(['24 Nov', '9 Dec', '24 Dec']);
  });
});
