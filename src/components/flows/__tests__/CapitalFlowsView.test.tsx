// @vitest-environment jsdom
/** Insiders and expansion as explore-flows-v3.html draws it. Only trades from a stored SEC filing may appear. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => {}, refresh: () => {}, replace: () => {} }),
  usePathname: () => '/flows',
  useSearchParams: () => new URLSearchParams(window.location.search),
}));
const closesRead = vi.hoisted(() => vi.fn());
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: closesRead }));

import { HowLyraWorks } from '@/components/HowLyraWorks';
import { CapitalFlowsView } from '@/components/flows/CapitalFlowsView';
import { listCapex } from '@/lib/capex-events';
import { buildInsiderFeed } from '@/lib/emerging-winner/flow';
import { listInsiderFlow } from '@/lib/insider-flow';

const SYDNEY = 'Australia/Sydney';
const scanned = '2026-12-16T01:00:00Z';
const buy = { date: '2026-10-05', side: 'buy', shares: 20, price_usd: 12.5, value_usd: 250 };
const sell = { ...buy, date: '2026-11-16', side: 'sell', price_usd: 10, value_usd: 200 };
const doc = {
  filed: '2026-12-15',
  read_at: scanned,
  url: 'https://www.sec.gov/Archives/edgar/data/111/222/ownership.xml',
  transactions: [buy, sell],
};
/** Another filing: its number, its day and what is on it. */
const form = (n: number, filed: string, transactions: unknown[] = [buy], extra: Record<string, unknown> = {}) => ({ ...doc, url: doc.url.replace('222', String(n)), filed, transactions, ...extra });
const feedOf = (filings: unknown, symbol = 'EXA') => buildInsiderFeed(scanned, 1, [{ symbol, filings, notRead: 0 }]);

/** Finished daily closes to a day, as /api/holdings/closes sends them: each a dollar over the one before. */
function closesTo(last = '2026-12-15', count = 100) {
  const end = Date.parse(`${last}T00:00:00Z`);
  const dates = Array.from({ length: count }, (_, at) => new Date(end - (count - 1 - at) * 86_400_000).toISOString().slice(0, 10));
  return { dates, closes: dates.map((_, at) => 100 + at), lastDayFinished: true };
}
const priced = (series: ReturnType<typeof closesTo>) => closesRead.mockImplementation(async (key: string) => Object.fromEntries(key.split(',').map((symbol) => [symbol, series])));
const laptop = (on: boolean) => {
  window.matchMedia = ((query: string) => ({ matches: on, media: query, addEventListener: () => {}, removeEventListener: () => {} })) as unknown as typeof window.matchMedia;
};
const settle = () => act(async () => { await Promise.resolve(); await Promise.resolve(); });
const card = (name: string | RegExp) => screen.getByRole('region', { name });
const rows = () => within(card('Newest first')).getAllByRole('button');
const pick = (name: string) => fireEvent.click(within(screen.getByRole('group', { name: 'Filter activity' })).getByRole('button', { name }));
const source = () => screen.getByRole('link', { name: 'How it works' });
/** The page's words: a line's last words are kept together with a no-break space. */
const shownText = (node: Element = document.body) => (node.textContent ?? '').replace(/\u00a0/g, ' ');

beforeEach(() => {
  laptop(false);
  window.history.replaceState(null, '', '/flows');
  // A row says "Tue" for a close in the last week, so the day it is read on is fixed.
  vi.spyOn(Date, 'now').mockReturnValue(Date.parse(scanned));
  closesRead.mockReset();
  closesRead.mockResolvedValue(null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('with nothing to show', () => {
  it('says plainly there is no data yet, and shows no invented rows', () => {
    render(<CapitalFlowsView />);
    expect(shownText(screen.getByRole('status'))).toContain('No data yet.');
    expect(shownText(screen.getByRole('status'))).toContain('Insider and expansion records are not connected.');
    expect(shownText(source().parentElement!)).toBe('Nothing is shown here until it is real · How it works');
    expect(screen.queryByText(listInsiderFlow()[0].context)).toBeNull();
    expect(screen.queryByText(listCapex()[0].summary)).toBeNull();
    expect(closesRead).not.toHaveBeenCalled();
  });

  it('separates a scan that could not be read from one with no trades in it', () => {
    const view = render(<CapitalFlowsView feed={feedOf(null)} />);
    expect(shownText(screen.getByRole('alert'))).toContain('This page did not load.');
    expect(shownText(screen.getByRole('alert'))).toContain('Nothing is shown rather than something out of date.');
    expect(screen.getByText('Could not load')).toBeTruthy();
    expect(source().parentElement!.textContent).toContain('no earlier read kept');
    expect(screen.getByRole('button', { name: 'Try again' }).className).toContain('w-full');
    view.rerender(<CapitalFlowsView feed={feedOf([])} zone={SYDNEY} />);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('No matching trades in the filings Lyra read.');
    // No bar and no line of days for nothing: the count says it, with whose filings were read.
    expect(card('0 insider trades in 30 days').querySelector('[role="img"]')).toBeNull();
    expect(screen.getByText('Filings read for 1 of the 1 companies in the Rising names scan')).toBeTruthy();
  });

  it('says Expansion has no source, invents none, and points at the tabs that do', () => {
    render(<CapitalFlowsView feed={feedOf([doc])} zone={SYDNEY} />);
    pick('Expansion');
    expect(within(card('Expansion')).getByText('Expansion has no source yet')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Newest first' })).toBeNull();
    expect(screen.queryByText(listCapex()[0].summary)).toBeNull();
    expect(shownText(source().parentElement!)).toBe('Insider trades are on the other tabs · Research, not advice · How it works');
  });
});

describe('the last 30 days', () => {
  it('sets bought against sold by value, marks each day one was filed, and counts every trade', () => {
    const feed = buildInsiderFeed(scanned, 2, [{ symbol: 'EXA', notRead: 0, filings: [doc, form(3, '2026-12-01'), form(4, '2026-12-01')] }, { symbol: 'EXB', filings: [], notRead: 0 }]);
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    const month = card('4 insider trades in 30 days');
    expect(within(month).getByText('By value, then by the day filed')).toBeTruthy();
    expect(within(month).getByRole('img', { name: 'US$750 bought, US$200 sold' })).toBeTruthy();
    expect(within(within(month).getByRole('list', { name: 'By value' })).getAllByRole('listitem').map((key) => key.textContent!.replace(/\s/g, ' '))).toEqual([expect.stringMatching(/Bought.*US\$750/), expect.stringMatching(/Sold.*US\$200/)]);
    expect(within(month).getByRole('img', { name: 'By the day filed, 17 Nov to 16 Dec: 3 buys on 1 Dec and 15 Dec; 1 sale on 15 Dec' })).toBeTruthy();
    // Two buys filed on 1 Dec are one ring, and the key counts them both.
    expect([...month.querySelectorAll('[data-date-dot] [data-shape]')].map((mark) => mark.getAttribute('data-shape'))).toEqual(['insider', 'insider', 'sell']);
    expect(within(within(month).getByRole('list', { name: 'By the day filed' })).getAllByRole('listitem').map((key) => key.textContent)).toEqual(['3 bought', '1 sold']);
    expect(within(month).getByText('One mark for each day')).toBeTruthy();
    expect(within(month).getByText('Filings read for 2 of the 2 companies in the Rising names scan')).toBeTruthy();
    expect(within(month).queryByText('Records with incomplete details are excluded.')).toBeNull();
  });

  it('draws the picture from the filings read when some were not, and says trades may be missing', () => {
    const feed = buildInsiderFeed(scanned, 2, [{ symbol: 'EXA', notRead: 3, filings: [doc, form(3, '2026-12-01')] }, { symbol: 'EXB', filings: [], notRead: 0 }]);
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    const month = card('3 insider trades in the filings read');
    expect(within(month).getByRole('img', { name: 'US$500 bought, US$200 sold' })).toBeTruthy();
    expect(within(month).getByRole('img', { name: 'By the day filed, 17 Nov to 16 Dec: 2 buys on 1 Dec and 15 Dec; 1 sale on 15 Dec' })).toBeTruthy();
    expect(within(month).getByText('Some trades may be missing.')).toBeTruthy();
    expect(shownText(month)).toContain('1 of the 2 companies');
    // The card says it once: a row says only what was traded, as the drawing has it.
    // Newest first: by the day filed, then by the day traded. The sale of 16 Nov comes before the buy of 5 Oct filed with it.
    expect(rows().map((row) => shownText(row))).toEqual([expect.stringMatching(/15 DecSold US\$200$/), expect.stringMatching(/15 DecBought US\$250$/), expect.stringMatching(/1 DecBought US\$250$/)]);
  });

  it('keeps a valid sibling without counting a damaged record', () => {
    render(<CapitalFlowsView feed={feedOf([form(1, '2026-12-15', [buy, { ...buy, shares: 0 }])])} zone={SYDNEY} />);
    const month = card('1 insider trade in the filings read');
    expect(shownText(month)).toContain('Some trades may be missing.');
    // No sale was read, which is not the same as none: the picture names the buy alone.
    expect(within(month).getByRole('img', { name: 'US$250 bought' })).toBeTruthy();
    expect(shownText(month)).not.toMatch(/Sold|US\$0/);
    expect(shownText(rows()[0])).toContain('Bought US$250');
  });

  it('never gives a 30-day total when a company is missing, and keeps the fully checked company’s own figures', async () => {
    const feed = buildInsiderFeed(scanned, 2, [
      { symbol: 'EXA', filings: [form(1, '2026-12-15')], notRead: 0 },
      { symbol: 'EXB', filings: null, notRead: 0 },
    ]);
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    const month = card('1 insider trade in the filings read');
    expect(shownText(month)).toContain('1 of the 2 companies');
    expect(shownText()).not.toContain('in 30 days');
    fireEvent.click(rows()[0]!);
    await settle();
    expect(shownText()).toContain('1 buy filed, no sales');
  });

  it('keeps six purchases and their sources without a complete total or a claim that no sale occurred', async () => {
    const filings = Array.from({ length: 6 }, (_, i) => form(10 + i, `2026-12-${10 + i}`));
    const feed = buildInsiderFeed(scanned, 1, [{ symbol: 'EXA', filings, notRead: 1 }]);
    expect(feed).toMatchObject({ status: 'ready', covered: 0, partial: true, notReadBySymbol: { EXA: 1 } });
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    const month = card('6 insider trades in the filings read');
    expect(within(month).getByRole('img', { name: 'US$1.5K bought' })).toBeTruthy();
    expect(shownText()).not.toMatch(/in 30 days|US\$0/);
    fireEvent.click(rows()[0]!);
    await settle();
    expect(shownText()).toContain('did not check 1 Form 4 filing in the 90-day scan');
    expect(shownText()).toContain('Other trades may be missing.');
    expect(shownText()).not.toMatch(/no sales/i);
    expect([...card('6 filings').querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(filings.map(({ url }) => url).reverse());
  });

  it('qualifies a legacy sale without a count on the opened laptop row', async () => {
    laptop(true);
    const feed = buildInsiderFeed(scanned, 1, [{ symbol: 'EXA', filings: [form(1, '2026-12-15', [sell])] }]);
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    fireEvent.click(rows()[0]!);
    await settle();
    expect(shownText()).toContain('Lyra could not confirm full filing coverage.');
    expect(shownText()).not.toMatch(/no buys/i);
    expect(screen.getByRole('link', { name: /Open the Form 4/ }).getAttribute('href')).toBe(doc.url.replace('222', '1'));
  });

  it.each([1, null, undefined, -1, false, '0', 0.5])('never claims zero trades from an empty list with unchecked or unknown coverage (%s)', (notRead) => {
    const feed = buildInsiderFeed(scanned, 1, [{ symbol: 'EXA', filings: [], notRead }]);
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    expect(shownText(card('Insider filings in the last 30 days'))).toContain('Some trades may be missing.');
    expect(shownText()).not.toContain('0 insider trades');
  });
});

describe('the trades', () => {
  it('leads each with the company, who filed and its price, and ties what they did to its mark in the picture', async () => {
    priced(closesTo());
    render(<CapitalFlowsView feed={feedOf([form(1, '2026-12-15', [buy], { role: { kind: 'director' } }), form(2, '2026-12-01', [sell], { role: { kind: 'officer', title: 'President and Chief Executive Officer' } }), form(3, '2026-11-20', [buy])])} zone={SYDNEY} />);
    await settle();
    const text = rows().map((row) => shownText(row));
    expect(text).toHaveLength(3);
    expect(text[0]).toMatch(/EXA.*Director · 15 Dec.*US\$199\.00.*\+0\.5% Tue.*Bought US\$250$/);
    expect(text[1]).toMatch(/Chief executive · 1 Dec.*Sold US\$200$/);
    // A filing stored before the scan kept the role, as most of Production's are today.
    expect(text[2]).toMatch(/Insider · 20 Nov.*Bought US\$250$/);
    expect(rows().map((row) => row.querySelector('[data-reasons] [data-shape]')?.getAttribute('data-shape'))).toEqual(['insider', 'sell', 'insider']);
    // One read of public closes for the names on screen, by ticker alone.
    expect(closesRead).toHaveBeenCalledWith('EXA', '1y');
    // The figures name their source and when it was scanned, and the link opens this page's own section.
    expect(shownText(source().parentElement!)).toBe('Insider trades: SEC Form 4, by the day filed, scanned 12pm, 16 Dec · Prices: Yahoo Finance · Research, not advice · How it works');
    expect(source().getAttribute('href')).toBe('/account/how-it-works#insider-trades');
    expect(document.body.textContent).not.toMatch(/Example data/);
  });

  it('puts a company\'s filings within a week on one row, and never says how many people they were', () => {
    render(<CapitalFlowsView feed={feedOf([form(1, '2026-12-15', [buy], { role: { kind: 'director' } }), form(2, '2026-12-12', [buy], { role: { kind: 'director' } }), form(3, '2026-12-08', [buy], { role: { kind: 'director' } })])} zone={SYDNEY} />);
    expect(rows()).toHaveLength(1);
    expect(shownText(rows()[0])).toContain('3 filings · 15 Dec');
    expect(shownText(rows()[0])).toContain('Bought US$750 since 8 Dec');
    expect(document.body.textContent).not.toMatch(/directors|insiders bought/);
  });

  it('filters buys and sales, and keeps the 30 days for both', () => {
    render(<CapitalFlowsView feed={feedOf([doc])} zone={SYDNEY} />);
    expect(rows()).toHaveLength(2);
    pick('Buys');
    expect(rows().map((row) => /Bought/.test(shownText(row)))).toEqual([true]);
    pick('Sells');
    expect(rows().map((row) => /Sold/.test(shownText(row)))).toEqual([true]);
    expect(card('2 insider trades in 30 days')).toBeTruthy();
  });

  it('shows twelve at a time, and says so when their prices could not be read', async () => {
    const feed = buildInsiderFeed(scanned, 13, Array.from({ length: 13 }, (_, at) => ({ symbol: `EX${at}`, notRead: 0, filings: [form(at + 1, '2026-12-15')] })));
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    await settle();
    expect(rows()).toHaveLength(12);
    expect(screen.getByText('Prices could not be read just now.')).toBeTruthy();
    expect(source().parentElement!.textContent).not.toContain('Yahoo');
    // Another try asks again on the spot, and while it still fails the button stays.
    const before = closesRead.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Try again to read the prices' }));
    expect(document.activeElement).not.toBe(document.body);
    await settle();
    expect(closesRead.mock.calls.length).toBe(before + 1);
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more trades' }));
    await settle();
    expect(rows()).toHaveLength(13);
    expect(screen.queryByRole('button', { name: 'Show more trades' })).toBeNull();
  });

  it('says only some prices could not be read when the first twelve have theirs', async () => {
    priced(closesTo());
    const feed = buildInsiderFeed(scanned, 13, Array.from({ length: 13 }, (_, at) => ({ symbol: `EX${at}`, notRead: 0, filings: [form(at + 1, '2026-12-15')] })));
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    await settle();
    expect(screen.queryByText(/could not be read just now/)).toBeNull();
    closesRead.mockResolvedValue(null);
    fireEvent.click(screen.getByRole('button', { name: 'Show more trades' }));
    await settle();
    expect(screen.getByText('Some prices could not be read just now.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again to read the prices' })).toBeTruthy();
  });
});

describe('a trade opened', () => {
  const opened = async (filings: unknown, series = closesTo(), props: Record<string, unknown> = {}) => {
    priced(series);
    const view = render(<CapitalFlowsView feed={feedOf(filings)} zone={SYDNEY} {...props} />);
    await settle();
    fireEvent.click(rows()[0]!);
    await settle();
    return view;
  };
  const fact = (name: string) => within(card('What was filed')).getByText(name).closest('li')!.textContent;

  it('is the company\'s price, the price with the day it was filed marked, who it was and the form itself', async () => {
    const { container } = await opened([form(1, '2026-12-14', [buy], { role: { kind: 'director' } }), form(2, '2026-12-01')], closesTo(), { companies: { EXA: 'Example Aerospace' }, industries: { EXA: 'Space' } });
    expect(window.location.search).toBe('?row=EXA-buy-2026-12-14');
    expect(screen.getAllByRole('heading', { level: 1 }).map((name) => name.textContent)).toEqual(['A director bought']);
    expect(screen.getByText('EXA · Example Aerospace · Space')).toBeTruthy();
    const price = card('Price').textContent!;
    expect(price).toContain('US$199.00');
    expect(price).toContain('+US$1.00 (+0.5%) on the day');
    expect(price).toContain('At the close, Tue 15 Dec');
    const chart = card('US$250, filed Mon 14 Dec');
    expect(within(chart).getByText('A ring for each day with an insider buy filed, last 30 days')).toBeTruthy();
    expect(within(chart).getByRole('img').getAttribute('aria-label')).toMatch(/^EXA daily closes over three months, \+\d+\.\d%, with insider buys filed 1 Dec and 14 Dec$/);
    // The opened day has its own ring and words, the other day a ring.
    expect(container.querySelector('[data-event]')!.getAttribute('data-event')).toBe('insider');
    expect(container.querySelector('[data-pin-label]')!.textContent).toBe('Bought14 Dec · US$250');
    expect([...container.querySelectorAll('[data-pin]')].map((pin) => pin.getAttribute('data-pin'))).toEqual(['insider']);
    expect(fact('Who')).toContain('A director of the company');
    expect(fact('Traded')).toContain('5 Oct 2026');
    expect(fact('Shares')).toContain('20 at US$12.50, US$250.00 in all');
    expect(fact('Last 30 days')).toContain('2 buys filed, no sales');
    const link = screen.getByRole('link', { name: /Open the Form 4/ });
    expect([link.getAttribute('href'), link.getAttribute('target')]).toEqual([doc.url.replace('222', '1'), '_blank']);
    expect(shownText(source().parentElement!)).toBe('Insider trades: SEC Form 4, read 12pm, 16 Dec · Prices: Yahoo Finance · Research, not advice · How it works');
  });

  it('puts a weekend\'s filing on the next close under its own day, and says when one is newer than the last close', async () => {
    const week = closesTo('2026-12-15');
    const open = week.dates.map((date) => ![0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()));
    const trading = { ...week, dates: week.dates.filter((_, at) => open[at]), closes: week.closes.filter((_, at) => open[at]) };
    // Saturday 12 Dec, and a sale has the sold triangle.
    const { container } = await opened([form(1, '2026-12-12', [sell])], trading);
    expect(container.querySelector('[data-event]')!.getAttribute('data-event')).toBe('sell');
    expect(container.querySelector('[data-pin-label]')!.textContent).toBe('Sold12 Dec · US$200');
    expect(screen.queryByText(/Filed after the last close/)).toBeNull();
    cleanup();
    window.history.replaceState(null, '', '/flows');
    const later = await opened([form(1, '2026-12-15')], closesTo('2026-12-14'));
    expect(screen.getByText('Filed after the last close, Mon 14 Dec.')).toBeTruthy();
    // Never moved to an edge.
    expect(later.container.querySelector('[data-event]')).toBeNull();
  });

  it('gives each of several filings its own row, with who, what and its own form', async () => {
    await opened([form(1, '2026-12-15', [buy, { ...buy, date: '2026-10-06', price_usd: 13, value_usd: 260 }], { role: { kind: 'officer', title: 'EVP, Chief Financial Officer' } }), form(2, '2026-12-10', [buy], { role: { kind: 'large owner' }, read_at: null })]);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('2 insider buys');
    const filings = card('2 filings');
    const [first, second] = [...filings.querySelectorAll('details')];
    expect(first!.querySelector('summary')!.textContent).toBe('Officer · 15 DecUS$510');
    expect(first!.textContent).toContain('An officer of the company: EVP, Chief Financial Officer');
    expect(first!.textContent).toContain('Traded: 5 Oct to 6 Oct 2026');
    expect(first!.textContent).toContain('40 at US$12.50 to US$13.00, US$510.00 in all');
    expect(first!.textContent).toContain('20 at US$13.00, 6 Oct 2026');
    expect(second!.textContent).toContain('Owns more than 10% of the company');
    expect(second!.textContent).toContain('Source read time not recorded.');
    expect([first, second].map((row) => row!.querySelector('a')!.getAttribute('href'))).toEqual([doc.url.replace('222', '1'), doc.url.replace('222', '2')]);
    expect(filings.textContent).toContain('2 buys filed, no sales');
    expect(screen.getByRole('link', { name: /Open the newest Form 4/ })).toBeTruthy();
  });

  it('says what a filing left out, and keeps the trade when the closes cannot be read', async () => {
    render(<CapitalFlowsView feed={feedOf([form(1, '2026-12-15', [{ ...buy, date: null }], { company: 'NORTHERN TRUST CORP', read_at: null })], 'NTRS')} zone={SYDNEY} />);
    fireEvent.click(rows()[0]!);
    await settle();
    // The issuer's own name, where the scan has none for it.
    expect(screen.getByText('NTRS · NORTHERN TRUST CORP')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('An insider bought');
    expect(fact('Who')).toContain('An insider, no role recorded');
    expect(fact('Traded')).toContain('Trade date not recorded');
    expect(screen.getByText('The daily closes could not be read just now.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Price' })).toBeNull();
    expect(shownText(source().parentElement!)).toBe('Insider trades: SEC Form 4, read time not recorded · Research, not advice · How it works');
  });

  it('is a view of its own on a phone, and Back returns to the list with the cursor on its row', async () => {
    await opened([doc]);
    expect(screen.queryByRole('region', { name: 'Newest first' })).toBeNull();
    act(() => {
      window.history.replaceState(null, '', '/flows');
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    expect(document.activeElement).toBe(rows()[0]);
  });

  it('sits beside the list on a laptop, with its row marked, in place of the 30 days', async () => {
    laptop(true);
    await opened([doc]);
    expect(rows()).toHaveLength(2);
    expect(rows().map((row) => row.getAttribute('aria-current'))).toEqual(['true', null]);
    expect(screen.getByText('An insider sold')).toBeTruthy();
    expect(screen.queryByRole('region', { name: /insider trades in 30 days/ })).toBeNull();
    fireEvent.click(rows()[1]!);
    await settle();
    expect(screen.getByText('An insider bought')).toBeTruthy();
    expect(screen.queryByText('An insider sold')).toBeNull();
  });

  it('opens from its address, on a row past the first twelve too, and an address with no such row is the list', async () => {
    laptop(true);
    const feed = buildInsiderFeed(scanned, 13, Array.from({ length: 13 }, (_, at) => ({ symbol: `EX${at}`, notRead: 0, filings: [form(at + 1, '2026-12-15')] })));
    window.history.replaceState(null, '', '/flows?row=EX12-buy-2026-12-15');
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    await settle();
    expect(rows()).toHaveLength(13);
    expect(rows()[12]!.getAttribute('aria-current')).toBe('true');
    cleanup();
    window.history.replaceState(null, '', '/flows?row=GONE-buy-2020-01-01');
    render(<CapitalFlowsView feed={feed} zone={SYDNEY} />);
    await settle();
    expect(rows()).toHaveLength(12);
    expect(card('13 insider trades in 30 days')).toBeTruthy();
  });
});

it('keeps a filing\'s trades if its company name is bad', () => {
  const bad = buildInsiderFeed(scanned, 1, [{ symbol: 'NTRS', filings: [{ ...doc, company: 42, transactions: [buy] }] }]);
  expect(bad.status === 'ready' ? bad.trades.map((tx) => [tx.symbol, tx.company, tx.value_usd]) : bad.status).toEqual([['NTRS', undefined, 250]]);
});

it('counts by filing day, deduplicates documents and drops bad lines without losing valid siblings', () => {
  const other = (filed: string) => ({ ...doc, filed, url: doc.url.replace('ownership', filed), transactions: [buy] });
  const feed = buildInsiderFeed(scanned, 1, [{ symbol: 'EXA', notRead: 0, filings: [
    other('2026-11-16'), other('2026-11-17'), other('2026-12-17'),
    { ...doc, url: 'https://www.sec.gov.example.com/Archives/edgar/data/111/222/ownership.xml' },
    { ...doc, transactions: [sell, { ...buy, shares: 0, price_usd: 0, value_usd: 0 }] }, doc,
  ] }]);
  expect(feed.status).toBe('ready');
  if (feed.status === 'ready') {
    expect(feed.partial).toBe(true);
    expect(feed.trades.map(t => [t.filed, t.side])).toEqual([['2026-12-15', 'sell'], ['2026-11-17', 'buy']]);
  }
});

it('keeps how the trades are read, and the two other SEC pages, in How it works', () => {
  const { container } = render(<HowLyraWorks />);
  const section = container.querySelector('#insider-trades')!;
  expect(section.textContent).toContain('Lyra checks up to six recent Form 4 filings per company');
  // Solo's page says the records are not connected, so its explainer says the same.
  expect(section.textContent).toContain('Solo has no insider records.');
  expect(section.textContent).toContain('counted by filing date');
  expect(section.textContent).toContain('cannot tell you why someone traded');
  expect([...section.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/filings', '/investors']);
});

it('keeps a trade whose stored role does not read, and calls it "Insider"', () => {
  const feed = buildInsiderFeed(scanned, 1, [{ symbol: 'EXA', notRead: 0, filings: [{ ...doc, transactions: [buy], role: { kind: 'chief of everything' } }, { ...doc, url: doc.url.replace('222', '9'), transactions: [buy], role: 'director' }] }]);
  expect(feed.status === 'ready' ? feed.trades.map((tx) => [tx.value_usd, tx.role]) : feed.status).toEqual([[250, undefined], [250, undefined]]);
  expect(feed.status === 'ready' && feed.partial).toBe(false);
});
