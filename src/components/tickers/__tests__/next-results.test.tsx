/** @vitest-environment jsdom */
/** The Next results row of "How it makes money" (ticker-v3.html, frame 1d), for made-up companies. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CompanyMoney } from '@/lib/sec/read';
import { CompanyMoneyCard } from '../CompanyMoney';
import { nextResultsRow, readNextResults, type StoredResults } from '../next-results';

afterEach(cleanup);

/** 6pm on Sunday 27 December in Sydney, 2am that day in New York. */
const NOW = new Date('2026-12-27T07:00:00Z');
const stored = (over: Partial<StoredResults> = {}): StoredResults => ({ results_date: '2027-01-21', is_estimate: false, read_at: '2026-12-26T22:40:00Z', ...over });
const CALENDAR = { periodEnd: '2026-09-30', beforeEnd: '2025-09-30' };
const SATURDAYS = { periodEnd: '2026-09-26', beforeEnd: '2025-09-27' };

describe('the row', () => {
  it('gives the quarter and the day, as drawn, with where it is from and whose day it is', () => {
    expect(nextResultsRow(stored(), CALENDAR, NOW)).toEqual({
      value: '21 Jan', second: 'Quarter to 31 Dec', source: 'Next results: Yahoo Finance, read Sun 27 Dec, by the day in New York.',
    });
  });

  it('never shows an estimate as a settled day', () => {
    expect(nextResultsRow(stored({ is_estimate: true }), CALENDAR, NOW)).toMatchObject({ value: 'About 21 Jan', second: "Quarter to 31 Dec, Yahoo's estimate" });
    expect(nextResultsRow(stored({ is_estimate: true }), null, NOW)).toMatchObject({ value: 'About 21 Jan', second: "Yahoo's estimate" });
  });

  it('names no quarter it cannot work out', () => {
    for (const quarter of [
      null,
      SATURDAYS,
      // A Saturday that was also the last day of its month, with the one a year before it that was not.
      { periodEnd: '2023-09-30', beforeEnd: '2022-09-24' },
      // The newest quarter is out and its filing is not in: the next one on from the last filing is the wrong one.
      { periodEnd: '2026-06-30', beforeEnd: '2025-06-30' },
    ]) {
      const row = nextResultsRow(stored(), quarter, NOW);
      expect(row?.value).toBe('21 Jan');
      expect(row?.second).toBeUndefined();
    }
  });

  it('gets the end of a short month right', () => {
    expect(nextResultsRow(stored({ results_date: '2027-03-25' }), { periodEnd: '2026-11-30', beforeEnd: '2025-11-30' }, NOW)?.second).toBe('Quarter to 28 Feb');
  });

  it('is left out with no day ahead, and stays up on the day itself in New York', () => {
    expect(nextResultsRow(undefined, CALENDAR, NOW)).toBeUndefined();
    expect(nextResultsRow(stored({ results_date: null }), CALENDAR, NOW)).toBeUndefined();
    // 9am on 22 January in Sydney is still the 21st in New York.
    const morning = new Date('2027-01-21T22:00:00Z');
    expect(nextResultsRow(stored({ read_at: '2027-01-20T22:40:00Z' }), CALENDAR, morning)?.value).toBe('21 Jan');
    expect(nextResultsRow(stored({ read_at: '2027-01-20T22:40:00Z' }), CALENDAR, new Date('2027-01-22T22:00:00Z'))).toBeUndefined();
  });

  it('says so when it was not read, and gives no day from an old read', () => {
    expect(nextResultsRow(null, CALENDAR, NOW)).toEqual({ second: 'Not read just now' });
    expect(nextResultsRow(stored({ read_at: '2026-12-10T22:40:00Z' }), CALENDAR, NOW)).toEqual({ second: 'Not read since Fri 11 Dec' });
  });
});

describe('the read', () => {
  const answer = (status: number, body: unknown = []) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;
  const read = (fetchImpl: typeof fetch) => readNextResults('NWR', fetchImpl, 'https://db.example', 'anon');

  it('asks for one company, and tells nothing kept from a read that failed', async () => {
    const kept = answer(200, [stored()]);
    expect(await read(kept)).toEqual(stored());
    expect(vi.mocked(kept).mock.calls[0]![0]).toContain('/rest/v1/next_results?select=results_date,is_estimate,read_at&symbol=eq.NWR');
    expect(await read(answer(200, []))).toBeUndefined();
    // Before the table is there, the row is left out and not called a fault.
    expect(await read(answer(404, { code: 'PGRST205' }))).toBeUndefined();
    expect(await read(answer(404, { message: 'no such path' }))).toBeNull();
    expect(await read(answer(500))).toBeNull();
    expect(await read(vi.fn(async () => { throw new Error('no answer'); }) as unknown as typeof fetch)).toBeNull();
  });

  it('asks nobody with no database', async () => {
    const never = answer(200);
    expect(await readNextResults('NWR', never, undefined, undefined)).toBeUndefined();
    expect(never).not.toHaveBeenCalled();
  });
});

describe('on the card', () => {
  const READ: Extract<CompanyMoney, { state: 'ok' }> = {
    state: 'ok', symbol: 'NWR', cik: 11, readAt: '2026-12-25T00:00:00Z',
    figures: { periodEnd: '2025-12-31', filed: '2026-02-10', form: '10-K', revenue: 115e6, revenueGrowth: 37, grossMargin: 40, operatingMargin: 10, netIncome: 60e6, freeCashFlow: 5e6, cash: 90e6, longTermDebt: null, sharesGrowth: 9 },
    money: { quarter: null, perShare: null, years: [{ periodEnd: '2025-12-31', sales: 115e6, filing: null }] },
  };

  it('stands over Dividend, with its source under the card', () => {
    render(<CompanyMoneyCard read={READ} results={nextResultsRow(stored(), CALENDAR, NOW)} dividend={{ second: 'None in the last 12 months' }} />);
    const card = screen.getByRole('region', { name: 'How it makes money' });
    const text = card.textContent!.replace(/\s/g, ' ');
    expect(text.indexOf('Next results')).toBeLessThan(text.indexOf('Dividend'));
    expect(within(card).getByText('21 Jan')).toBeTruthy();
    expect(text).toContain('Next results: Yahoo Finance, read Sun 27 Dec, by the day in New York.');
  });

  it('is not there when no day is known', () => {
    render(<CompanyMoneyCard read={READ} dividend={{ second: 'None in the last 12 months' }} />);
    expect(screen.getByRole('region', { name: 'How it makes money' }).textContent).not.toContain('Next results');
  });
});
