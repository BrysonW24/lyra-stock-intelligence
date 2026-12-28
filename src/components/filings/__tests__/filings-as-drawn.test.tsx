// @vitest-environment jsdom
/** Company filings as explore-filings-v3.html draws it: a bar by kind, rows that lead with the company, and a filing opened. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(window.location.search) }));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { FilingsView } from '@/components/filings/FilingsView';
import { COUNTED_FROM, filedFigure } from '@/components/filings/filed-figure';
import { scanPrices } from '@/components/filings/scan-prices';
import type { Closes } from '@/components/radar/OpenedPrice';
import { filingKind } from '@/lib/sec/filing-kind';
import type { LiveFiling } from '@/lib/sec/filings-live';
import type { SignalRow } from '@/types/scanner';

const accession = (n: number) => `0000796343-26-${String(n).padStart(6, '0')}`;
const filing = (n: number, over: Partial<LiveFiling> = {}): LiveFiling => ({
  symbol: 'ADBE', name: 'Adobe', form: '8-K', filed: '2026-12-10', covers: 'Current report: results of operations', readAt: '2026-12-12T01:00:00Z',
  url: `https://www.sec.gov/Archives/edgar/data/796343/${accession(n).replace(/-/g, '')}/adbe-${n}.htm`, ...over,
});
const RESULTS = filing(1);
const QUARTERLY = filing(2, { symbol: 'NVDA', name: 'NVIDIA', form: '10-Q', covers: 'Quarterly report', filed: '2026-12-09' });
const ANNUAL = filing(3, { symbol: 'AMAT', name: 'Applied Materials', form: '10-K', covers: 'Annual report', filed: '2026-12-11' });
const OTHER = filing(4, { symbol: 'NXPI', name: 'NXP Semiconductors', covers: 'Current report: new debt', filed: '2026-12-11' });
const board = (rows: LiveFiling[], older: LiveFiling[] = []) => ({ rows, older, total: rows.length + older.length, read: 63, pending: 0, unavailable: false });
const PRICES = {
  ADBE: { value: 'US$418.20', sub: '+0.8% today', tone: 'up' as const },
  NVDA: { value: 'US$182.40', sub: '-1.2% today', tone: 'down' as const },
  AMAT: { value: 'US$214.50', sub: '0.0% today', tone: 'flat' as const },
  NXPI: { value: 'US$228.90', sub: 'Move not read', tone: 'flat' as const },
};
const CLOSES = { dates: ['2026-12-09', '2026-12-10', '2026-12-11'], closes: [90, 100, 103.1], lastDayFinished: true };
const laptop = (on: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const choose = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  laptop(false);
  window.history.replaceState(null, '', '/filings');
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('the count and its bar', () => {
  it('splits every filing of the month into four kinds that add up to the count over them', () => {
    // The page is given the newest sixty and the rest apart: both are counted.
    render(<FilingsView live={board([ANNUAL, OTHER, RESULTS], [QUARTERLY, filing(5, { filed: '2026-12-02', covers: 'Current report: other events' })])} prices={PRICES} />);
    const card = screen.getByRole('status');
    expect(within(card).getByText('5')).toBeTruthy();
    expect(within(card).getByRole('img', { name: 'Results 1, Quarterly 1, Annual 1, Other 2' })).toBeTruthy();
    expect(within(within(card).getByRole('list', { name: 'Filings by kind' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['Results1', 'Quarterly1', 'Annual1', 'Other2']);
  });

  it('draws no bar over a list that does not hold every filing counted', () => {
    render(<FilingsView live={{ ...board([RESULTS]), total: 87 }} prices={PRICES} />);
    expect(within(screen.getByRole('status')).queryByRole('img')).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Newest 1 shown');
  });

  it('gives a filing one kind, by what it covers', () => {
    expect([ANNUAL, QUARTERLY, RESULTS, OTHER].map(({ form, covers }) => filingKind(form, covers))).toEqual(['annual', 'quarterly', 'results', 'other']);
    expect(filingKind('20-F', 'Annual report (foreign issuer)')).toBe('annual');
    // Only a current report names what it covers item by item.
    expect(filingKind('6-K', 'results of operations')).toBe('other');
  });
});

describe('a row', () => {
  const row = (name: RegExp) => screen.getByRole('link', { name });

  it("leads with the company, its price and the day's move, then says what was filed with its kind's dot", () => {
    render(<FilingsView live={board([ANNUAL, OTHER, RESULTS, QUARTERLY])} prices={PRICES} />);
    expect(screen.getAllByRole('heading', { level: 2 }).map((day) => day.textContent)).toEqual(['Fri 11 Dec', 'Thu 10 Dec', 'Wed 9 Dec']);
    const adobe = row(/ADBE/);
    expect(adobe.textContent).toBe('ADBEAdobeUS$418.20+0.8% todayResults8-K');
    expect(within(adobe).getByText('+0.8% today').className).toContain('text-positive');
    expect(within(row(/NVDA/)).getByText('-1.2% today').className).toContain('text-negative-soft');
    expect([/AMAT/, /NXPI/, /ADBE/, /NVDA/].map((name) => row(name).querySelector('[data-kind]')?.getAttribute('data-kind'))).toEqual(['annual', 'other', 'results', 'quarterly']);
    expect(closesRead).not.toHaveBeenCalled();
    expect(screen.getByText(/Prices: Yahoo Finance/)).toBeTruthy();
  });

  it('shows the last close of a company the scan has no price for', async () => {
    closesRead.mockResolvedValue({ ADBE: CLOSES });
    render(<FilingsView live={board([RESULTS, QUARTERLY])} prices={{ NVDA: PRICES.NVDA }} />);
    await settle();
    expect(closesRead.mock.calls).toEqual([['ADBE', '1y']]);
    expect(row(/ADBE/).textContent).toMatch(/US\$103\.10\+3\.1%/);
  });

  it('shows no price, and names no source for one, when none was read', async () => {
    render(<FilingsView live={board([RESULTS])} />);
    await settle();
    expect(row(/ADBE/).querySelector('[data-price]')).toBeNull();
    expect(screen.queryByText(/Prices:/)).toBeNull();
  });

  it("takes the scan's price only when it is real", () => {
    vi.useFakeTimers({ now: new Date('2026-12-14T01:00:00Z'), toFake: ['Date'] });
    const signal = (over: Partial<SignalRow>) => ({ symbol: 'ADBE', close: 418.2, priceChange1d: 0.8, lastUpdated: '2026-12-11T21:00:00Z', ...over }) as SignalRow;
    const prices = scanPrices([signal({}), signal({ symbol: 'NVDA', sample: true }), signal({ symbol: 'AMAT', close: Number.NaN }), signal({ symbol: 'NXPI', priceChange1d: Number.NaN })], 'supabase');
    expect(Object.keys(prices)).toEqual(['ADBE', 'NXPI']);
    expect(prices.ADBE).toMatchObject({ value: 'US$418.20', tone: 'up' });
    expect(prices.ADBE!.sub).toMatch(/^\+0\.8%/);
    expect(prices.NXPI).toMatchObject({ sub: 'Move not read\nPrice Fri', tone: 'flat' });
  });
});

it('says so when none of the names in the account filed, and keeps the count of them all', () => {
  render(<FilingsView live={board([RESULTS, QUARTERLY])} prices={PRICES} book={{ mode: 'account', symbols: ['MSFT'] }} />);
  choose('Yours');
  expect(screen.getByText('None of your names filed in the last 30 days.')).toBeTruthy();
  expect(screen.getByText('Only the companies Lyra scans are listed here.')).toBeTruthy();
  expect(within(screen.getAllByRole('status')[0]!).getByText('2')).toBeTruthy();
  expect(screen.queryByText(/Prices:/)).toBeNull();
  choose('Annual');
  expect(screen.getByText('No annual reports filed in the last 30 days.')).toBeTruthy();
});

it('keeps incomplete coverage beside the count and qualifies empty filters until the list catches up', () => {
  const some = { ...board([RESULTS]), read: 62, pending: 37, unclear: ['ABC'], notListed: ['DEF'] };
  const book = { mode: 'account' as const, symbols: ['MSFT'] };
  const { rerender } = render(<FilingsView live={some} prices={PRICES} book={book} />);
  choose('Yours');
  expect(screen.getAllByRole('status')[0]!.textContent).toContain('60 of 99 tickers matched to SEC lists · 37 still to read · 2 unmatched');
  expect(screen.getByText('No SEC ticker match for DEF.')).toBeTruthy();
  expect(screen.getByText('No matching filings in the SEC lists available so far.')).toBeTruthy();
  expect(screen.queryByText(/None of your names filed/)).toBeNull();
  rerender(<FilingsView live={{ ...board([RESULTS]), read: 99 }} prices={PRICES} book={book} />);
  expect(screen.getByText('None of your names filed in the last 30 days.')).toBeTruthy();
  expect(screen.queryByText(/still to read/)).toBeNull();
});

describe('a filing opened beside the list on a laptop', () => {
  const button = (name: RegExp) => screen.getByRole('button', { name });

  it('shows what the price has done since, marks its row and keeps it in the address, and Back closes it', async () => {
    laptop(true);
    closesRead.mockResolvedValue({ ADBE: CLOSES });
    render(<FilingsView live={board([OTHER, RESULTS])} prices={PRICES} groups={{ ADBE: 'Software' }} summarised={[accession(1)]} />);
    expect(document.querySelector('[data-beside]')).toBeNull();
    fireEvent.click(button(/ADBE/));
    await settle();
    expect(document.querySelector('[data-beside]')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Results' })).toBeTruthy();
    expect(screen.getByText('ADBE · Adobe · Software')).toBeTruthy();
    const price = within(screen.getByRole('region', { name: 'Price' }));
    expect(price.getByText('Since it was filed, Thu 10 Dec')).toBeTruthy();
    expect(price.getByText('+3.1%').className).toContain('text-positive');
    expect(price.getByText('US$103.10 at the close, Fri 11 Dec · Form 8-K')).toBeTruthy();
    expect(price.getByText('Results filed')).toBeTruthy();
    expect(screen.getByText(new RegExp(COUNTED_FROM))).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open on SEC EDGAR' }).getAttribute('href')).toBe(RESULTS.url);
    expect(screen.getByRole('link', { name: 'Read the AI summary' }).getAttribute('href')).toBe(`/filings/${accession(1)}`);
    expect(button(/ADBE.*Results/).getAttribute('aria-current')).toBe('true');
    expect(new URLSearchParams(window.location.search).get('row')).toBe(`ADBE:${accession(1)}`);
    // A filing with no stored summary offers none.
    fireEvent.click(button(/NXPI/));
    await settle();
    expect(screen.queryByRole('link', { name: 'Read the AI summary' })).toBeNull();
    fireEvent.click(button(/^Back$/));
    await waitFor(() => expect(document.querySelector('[data-beside]')).toBeNull());
    expect(window.location.search).toBe('');
  });

  it('opens the filing its address names, on a phone as well, where it takes the place of the list', async () => {
    window.history.replaceState(null, '', `/filings?row=ADBE:${accession(1)}`);
    render(<FilingsView live={board([OTHER, RESULTS])} prices={PRICES} />);
    await settle();
    expect(screen.getByRole('heading', { name: 'Results' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /NXPI/ })).toBeNull();
    fireEvent.click(button(/^Back$/));
    expect(screen.getByRole('link', { name: /NXPI/ })).toBeTruthy();
    expect(window.location.search).toBe('');
  });
});

describe('the figure over an opened filing', () => {
  const read = (points: Array<[string, number]>): Closes => ({ kind: 'read', series: { currency: 'USD', points: points.map(([date, value]) => ({ date, value })) } });
  const filed = { filed: '2026-12-10', form: '8-K' };

  it("counts from the close on that day, or the next one when the market was shut, to the newest close", () => {
    expect(filedFigure(filed, read([['2026-12-09', 50], ['2026-12-10', 100], ['2026-12-23', 95]]))).toEqual({
      label: 'Since it was filed, Thu 10 Dec', value: '-5.0%', tone: 'down', lines: [], note: 'US$95.00 at the close, Wed 23 Dec · Form 8-K',
    });
    expect(filedFigure(filed, read([['2026-12-09', 50], ['2026-12-11', 100], ['2026-12-23', 110]])).value).toBe('+10.0%');
  });

  it('is the day it was filed, never a move, until there is a close since', () => {
    const day = { label: 'Filed', value: 'Thu 10 Dec', lines: [] };
    expect(filedFigure(filed, { kind: 'reading' })).toEqual({ ...day, note: 'Form 8-K' });
    expect(filedFigure(filed, { kind: 'failed' })).toEqual({ ...day, note: 'Form 8-K' });
    const at = (words: string) => ({ ...day, note: `${words} · Form 8-K` });
    expect(filedFigure(filed, read([['2026-12-08', 40], ['2026-12-09', 50]]))).toEqual(at('US$50.00 at the close, Wed 9 Dec'));
    expect(filedFigure(filed, read([['2026-12-09', 50], ['2026-12-10', 60]]))).toEqual(at('US$60.00 at the close, Thu 10 Dec'));
    // Closes that start after the filing do not hold its day.
    expect(filedFigure(filed, read([['2026-12-14', 50], ['2026-12-15', 60]]))).toEqual(at('US$60.00 at the close, Tue 15 Dec'));
  });

  it('gives the year of a filing from an earlier one', () => {
    expect(filedFigure({ filed: '2025-12-10', form: '10-K' }, read([['2025-12-10', 100], ['2026-12-01', 120]])).label).toBe('Since it was filed, 10 Dec 2025');
  });
});
