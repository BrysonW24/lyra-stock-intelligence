// @vitest-environment jsdom
/** An opened contract's ceiling and recorded payments, from its own record, and sales of another year left uncompared. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { againstSales, amountWithCode, moneyRows, outsideSalesYear } from '@/components/gov/award-figures';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import { AWARD_SUBSIDIARIES } from '@/lib/award-subsidiaries';
import type { GovAward } from '@/lib/gov-awards';
import { isSameRecipient, usaspendingWatchlist } from '@/lib/ingestion/usaspending';

const asked = vi.hoisted(() => vi.fn());
/** The contract's changes are their own read, with their own tests in award-changes.test.tsx: here they never answer. */
const changesAsked = vi.hoisted(() => vi.fn(() => new Promise(() => undefined)));
vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: () => Promise.resolve(null) }));
vi.mock('@/lib/request-portfolio-json', () => ({ requestPortfolioJson: (url: string) => (url.startsWith('/api/gov-awards/changes') ? changesAsked() : asked(url)) }));

const URL_OF = (id: string) => `https://www.usaspending.gov/award/CONT_AWD_${id}`;
const award = (extra: Partial<GovAward> = {}): GovAward => ({
  id: 'usa-1', region: 'US', kind: 'contract', agency: 'NASA', recipient: 'INTUITIVE MACHINES, LLC', tickers: ['LUNR'], theme: 'space-economy',
  amount: '$90M', amountUsd: 89_934_050, date: '2024-08-29', endDate: '2028-08-31', summary: 'Lunar delivery. More of it.', why: '',
  source: { name: 'USAspending', domain: 'usaspending.gov', url: URL_OF('MADEUP1') }, ...extra,
});
const MONEY = { committedUsd: 89_934_050, ceilingUsd: 122_244_000, paidUsd: 75_985_000, changedOn: '2026-12-01', readAt: '2026-12-31T06:00:00Z' };
const open = (one = award(), extra: object = {}) => {
  const { container } = render(<GovAwardsView awards={[one]} readStatus="complete" {...extra} />);
  fireEvent.click(container.querySelector('[data-award]')!);
};
const said = (name: string) => screen.getByText(name).nextElementSibling!.textContent;

beforeEach(() => asked.mockReset());
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '');
});

it('keeps zero on the list distinct from a changed commitment and an unknown payment', () => {
  const listed = amountWithCode(award({ amountUsd: 0, amount: '$0' }));
  expect(listed).toBe('US$0');
  const record = { ...MONEY, paidUsd: null, changedOn: null };
  const rows = moneyRows({ ...record, committedUsd: 75 }, listed);
  expect(rows).toContainEqual(['Committed, on the record now', 'US$75']);
  expect(rows).toContainEqual(['Payments on the record', 'Not given']);
  expect(moneyRows({ ...record, committedUsd: 0 }, 'US$75')).toContainEqual(['Committed, on the record now', 'US$0']);
  expect(moneyRows({ ...record, committedUsd: 0 }, listed)).toHaveLength(3);
  expect(amountWithCode(award({ amountUsd: null }))).toBe('Not reported');
});

it('asks for the opened contract only, and gives its ceiling, the recorded payments and the day it changed', async () => {
  asked.mockResolvedValue({ money: MONEY });
  open();
  // The rows are there from the start, in grey and under the rest, so nothing below them moves.
  const names = () => [...document.querySelectorAll('dt')].map((name) => name.textContent);
  const drawn = ['From', 'Work due to end', 'Theme', 'Described as', 'Could be worth, with every option', 'Payments on the record', 'Record last changed'];
  const lines = () => screen.getByText(/USAspending does not hold every payment/).parentElement!.children.length;
  expect(screen.getByText('Reading its record')).toBeTruthy();
  expect(document.querySelectorAll('dd [data-skeleton]')).toHaveLength(3);
  expect([names(), lines()]).toEqual([drawn, 2]);
  expect(await screen.findByText(/^Record read/)).toBeTruthy();
  expect([names(), lines()]).toEqual([drawn, 2]);
  expect(document.querySelector('[data-skeleton]')).toBeNull();
  expect(said('Payments on the record')).toBe('US$76M');
  expect(said('Could be worth, with every option')).toBe('US$122M');
  expect(said('Record last changed')).toBe('1 Dec 2026');
  expect(document.body.textContent).toContain('so the payments figure can be missing or too low.');
  expect(screen.queryByText('Committed, on the record now')).toBeNull();
  expect(asked.mock.calls.map(([url]) => url)).toEqual([`/api/gov-awards/money?record=${encodeURIComponent(URL_OF('MADEUP1'))}`]);
});

it('says a read that failed, leaves the rows out, and tries again', async () => {
  asked.mockResolvedValueOnce(null).mockResolvedValueOnce({ money: MONEY });
  open();
  expect(await screen.findByText('USAspending did not give what it could be worth or its payments just now.')).toBeTruthy();
  expect(screen.queryByText('Payments on the record')).toBeNull();
  expect(said('From')).toBe('NASA');
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(screen.getByText('Reading its record')).toBeTruthy();
  expect(await screen.findByText('US$76M')).toBeTruthy();
  expect(asked).toHaveBeenCalledTimes(2);
});

it("asks nothing where the link is not to one contract's record", () => {
  open(award({ source: { name: 'USAspending', domain: 'usaspending.gov', url: 'https://www.usaspending.gov/' } }));
  expect(asked).not.toHaveBeenCalled();
  expect(screen.queryByText(/could be worth/)).toBeNull();
});

it('says a figure is missing, and names a committed amount that has moved', () => {
  expect(moneyRows({ ...MONEY, committedUsd: 95_000_000, ceilingUsd: null, paidUsd: null, changedOn: null }, 'US$90M')).toEqual([
    ['Could be worth, with every option', 'Not clear on the record'], ['Payments on the record', 'Not given'], ['Record last changed', 'Not given'], ['Committed, on the record now', 'US$95M'],
  ]);
  expect(moneyRows({ ...MONEY, paidUsd: 0 }, 'US$90M')).toContainEqual(['Payments on the record', 'US$0']);
});

it('compares a contract with sales only where some of its work falls in that year', () => {
  const sales = { usd: 100_000_000, yearTo: '2025-12-31' };
  const work = (date: string, endDate?: string) => award({ amountUsd: 50_000_000, date, endDate });
  expect(againstSales(work('2025-06-01', '2026-03-01'), sales)!.words).toBe('50% of US$100M');
  for (const other of [work('2026-01-01', '2026-09-30'), work('2024-02-01', '2024-12-31')]) {
    expect(outsideSalesYear(other, sales)).toBe(true);
    expect(againstSales(other, sales)).toBeNull();
  }
  // With no end date the period is not known, so it is not called another year's.
  expect(outsideSalesYear(work('2026-02-01'), sales)).toBe(false);
  expect(againstSales(work('2026-02-01'), sales)).toBeNull();
  asked.mockResolvedValue(null);
  open(work('2026-01-01', '2026-09-30'), { sales: { LUNR: sales } });
  expect(document.body.textContent).toContain('Its work falls outside the last year of sales Lyra holds, to 31 Dec 2025, so the two are not compared.');
  expect(document.body.textContent).not.toContain('Sales: company filings');
});

it('names the businesses whose contracts are not counted, with the record that says who owns them', () => {
  const { container } = render(<GovAwardsView awards={[award()]} readStatus="complete" companies={{ LUNR: 'Intuitive Machines' }} />);
  fireEvent.click(container.querySelector('[data-winners] li > button')!);
  const left = screen.getByRole('region', { name: 'Not counted here' });
  expect(within(left).getByRole('heading', { name: 'Not counted here' })).toBeTruthy();
  expect(within(left).getByText('Contracts won under these names are left out of the figures above.')).toBeTruthy();
  expect(left.textContent).toContain('Space Network Solutions LLC');
  expect(within(left).getByRole('link', { name: /opens in a new tab/ })).toBeTruthy();
  expect(left.textContent).toContain('USAspending names Intuitive Machines as its parent, checked 31 Dec 2026');
  expect(left.querySelector('a')!.getAttribute('href')).toContain('/award/CONT_AWD_80GSFC23CA051');
  cleanup();
  window.history.replaceState(null, '');
  const other = render(<GovAwardsView awards={[award({ tickers: ['AMSC'] })]} readStatus="complete" />);
  fireEvent.click(other.container.querySelector('[data-winners] li > button')!);
  expect(screen.queryByText('Not counted here')).toBeNull();
});

it('lists a business only where its recorded parent is the watched company, and never one already counted', () => {
  const names = Object.fromEntries(usaspendingWatchlist().map(({ symbol, recipient }) => [symbol, recipient]));
  for (const one of AWARD_SUBSIDIARIES) {
    expect(isSameRecipient(one.name, names[one.symbol]!), one.name).toBe(false);
    expect(one.uei).not.toBe(one.parentUei);
    expect(isSameRecipient(one.parent, names[one.symbol]!), one.name).toBe(true);
  }
  expect(new Set(AWARD_SUBSIDIARIES.map(({ uei }) => uei)).size).toBe(AWARD_SUBSIDIARIES.length);
});
