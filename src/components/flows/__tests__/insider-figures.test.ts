import { describe, expect, it } from 'vitest';
import type { InsiderFeed } from '@/lib/emerging-winner/flow';
import { companyWords, didWords, filedWords, rowsOf, sharesWords, thirtyDays, titleOf, tradedWords, tradesOf, usd, whoWords } from '../insider-figures';

type Line = Extract<InsiderFeed, { status: 'ready' }>['trades'][number];
/** One line of a Form 4. `form` is the filing it is on. */
const line = (form: string, filed: string, extra: Partial<Line> = {}): Line => ({
  symbol: 'EXA', side: 'buy', date: filed, shares: 100, price_usd: 10, value_usd: 1000, filed, url: `https://www.sec.gov/Archives/edgar/data/1/${form}/x.xml`, readAt: null, ...extra,
});

describe('trades', () => {
  it('counts one filing as one trade with its lines added up, and its buys apart from its sales', () => {
    const trades = tradesOf([
      line('1', '2026-12-15', { shares: 100, price_usd: 12, value_usd: 1200 }),
      line('1', '2026-12-15', { shares: 50, price_usd: 14, value_usd: 700, date: '2026-12-14' }),
      line('1', '2026-12-15', { side: 'sell', value_usd: 300 }),
      line('2', '2026-12-10'),
    ]);
    expect(trades.map(({ side, filed, value, lots }) => [side, filed, value, lots.length])).toEqual([['buy', '2026-12-15', 1900, 2], ['sell', '2026-12-15', 300, 1], ['buy', '2026-12-10', 1000, 1]]);
    expect(sharesWords(trades[0]!)).toBe('150 at US$12.00 to US$14.00, US$1,900.00 in all');
    expect(sharesWords(trades[2]!)).toBe('100 at US$10.00, US$1,000.00 in all');
    expect(tradedWords(trades[0]!.lots)).toBe('14 Dec to 15 Dec 2026');
  });

  it('says the day or days the shares changed hands, across a new year, and a form that kept none', () => {
    const lot = (date: string | null) => ({ date, shares: 1, price_usd: 1 });
    expect(tradedWords([lot('2026-10-05'), lot('2026-10-05')])).toBe('5 Oct 2026');
    expect(tradedWords([lot('2027-01-04'), lot('2026-12-30')])).toBe('30 Dec 2026 to 4 Jan 2027');
    expect(tradedWords([lot(null)])).toBe('Trade date not recorded');
    expect(tradedWords([lot('2026-10-05'), lot(null)])).toBe('5 Oct 2026, some with no day recorded');
  });
});

describe('rows', () => {
  it('puts filings by one company on one side within a week of the newest on one row, and an earlier one on its own', () => {
    const rows = rowsOf(tradesOf([
      line('1', '2026-12-16', { value_usd: 600_000, role: { kind: 'director' } }),
      line('2', '2026-12-12', { value_usd: 900_000 }),
      line('3', '2026-12-12', { side: 'sell' }),
      line('4', '2026-12-09', { value_usd: 1_100_000 }),
      line('5', '2026-12-08', { role: { kind: 'director' } }),
      line('6', '2026-12-08', { symbol: 'EXB', role: { kind: 'officer', title: 'Chief Executive Officer' } }),
    ]));
    expect(rows.map(({ id }) => id)).toEqual(['EXA-buy-2026-12-16', 'EXA-sell-2026-12-12', 'EXA-buy-2026-12-08', 'EXB-buy-2026-12-08']);
    const [three, sold, one, chief] = rows;
    // Lyra keeps no name, so three filings are never "3 directors" or "3 insiders".
    expect([whoWords(three!), didWords(three!), titleOf(three!), filedWords(three!)]).toEqual(['3 filings · 16 Dec', 'Bought US$2.6M since 9 Dec', '3 insider buys', 'US$2.6M, filed 9 Dec to Wed 16 Dec']);
    expect([whoWords(sold!), didWords(sold!), titleOf(sold!)]).toEqual(['Insider · 12 Dec', 'Sold US$1.0K', 'An insider sold']);
    expect([whoWords(one!), titleOf(one!), filedWords(one!)]).toEqual(['Director · 8 Dec', 'A director bought', 'US$1.0K, filed Tue 8 Dec']);
    expect(titleOf(chief!)).toBe('The chief executive bought');
  });

  it('has no "since" for several filings on one day', () => {
    const [row] = rowsOf(tradesOf([line('1', '2026-12-16', { side: 'sell' }), line('2', '2026-12-16', { side: 'sell' })]));
    expect([whoWords(row!), didWords(row!), titleOf(row!)]).toEqual(['2 filings · 16 Dec', 'Sold US$2.0K', '2 insider sales']);
  });
});

it('writes money in the unit it is read in, and never prints 1,000 of a smaller one', () => {
  expect([0.42, 250, 999.4, 999.6, 1_250, 999_940, 999_960, 21_600_000, 999_940_000, 999_960_000, 2_400_000_000].map(usd))
    .toEqual(['US$0.42', 'US$250', 'US$999', 'US$1.0K', 'US$1.3K', 'US$999.9K', 'US$1.0M', 'US$21.6M', 'US$999.9M', 'US$1.0B', 'US$2.4B']);
});

describe('the last 30 days', () => {
  const trades = tradesOf([
    line('1', '2026-12-23', { side: 'sell', value_usd: 3000 }),
    line('2', '2026-12-22'),
    line('3', '2026-12-22'),
    line('4', '2026-12-22', { side: 'sell' }),
    line('5', '2026-11-24'),
  ]);

  it('puts one mark a day a side on a line from the first of the days to the day of the scan, and counts every trade', () => {
    // 10:30am in Sydney on the 24th is still the 23rd in UTC, which is the day the feed counts from.
    const { bought, sold, dots, ticks, said } = thirtyDays('2026-12-23T23:30:00Z', trades);
    expect([bought.count, bought.value, sold.count, sold.value]).toEqual([3, 3000, 2, 4000]);
    expect(dots.map(({ name, at, pin }) => [name, Number(at.toFixed(3)), pin])).toEqual([
      ['Bought, filed 24 Nov', 0, 'insider'], ['Bought, filed 22 Dec', 0.966, 'insider'], ['Sold, filed 22 Dec', 0.966, 'sell'], ['Sold, filed 23 Dec', 1, 'sell'],
    ]);
    expect(ticks.map(({ text }) => text)).toEqual(['24 Nov', '8 Dec', '23 Dec']);
    expect(said).toBe('By the day filed, 24 Nov to 23 Dec: 3 buys on 24 Nov and 22 Dec; 2 sales on 22 Dec and 23 Dec');
  });

  it('says one company\'s filings, its own side first, and never how many people they were', () => {
    expect(companyWords(trades, 'EXA', 'buy')).toBe('3 buys filed, 2 sales');
    expect(companyWords(trades, 'EXA', 'sell')).toBe('2 sales filed, 3 buys');
    expect(companyWords(tradesOf([line('1', '2026-12-22')]), 'EXA', 'buy')).toBe('1 buy filed, no sales');
  });
});
