/** A theme by its companies' own accounts: every company is either a row or named with its reason. Made-up companies. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompanyReading } from '@/lib/sec/read';

const store = new Map<string, unknown>();
let broken = false;
const asked: string[] = [];
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key) ?? null,
  cacheGetOrThrow: async (key: string) => {
    asked.push(key);
    if (broken) throw new Error('store away');
    return store.get(key) ?? null;
  },
  cacheSet: async () => true,
}));

import { readThemeAccounts, themeAccounts } from '@/lib/theme-accounts';

const NOW = new Date('2026-12-30T02:00:00Z');
const named = (symbol: string) => ({ symbol, name: `${symbol} Works` });
function reading(figures: Partial<NonNullable<CompanyReading['figures']>> = {}, readAt = '2026-12-29T20:00:00Z'): CompanyReading {
  const all = { periodEnd: '2026-03-31', filed: '2026-05-20', form: '10-K', revenue: 1_000, revenueGrowth: 20, grossMargin: 40, operatingMargin: 12, netIncome: 900, freeCashFlow: 50, cash: 10, longTermDebt: 0, ...figures };
  return {
    readAt,
    cik: 7,
    figures: { ...all, ...(all.operatingMargin === null ? {} : { marginFiling: { accession: '0000000007-26-000001', periodEnd: all.periodEnd, filed: all.filed, operating: all.operatingMargin } }) },
  };
}

beforeEach(() => {
  store.clear();
  broken = false;
  asked.length = 0;
});

describe('themeAccounts', () => {
  it('counts every company once, as a row or with its reason', () => {
    const companies = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE', '5801.T'].map(named);
    const { total, rows, missing } = themeAccounts(companies, {
      AAA: reading(),
      BBB: undefined,
      CCC: { readAt: '2026-12-29T20:00:00Z', figures: null, unclear: true },
      DDD: { readAt: '2026-12-29T20:00:00Z', cik: 9, figures: null },
      EEE: reading({ revenueGrowth: null, operatingMargin: null }),
      '5801.T': null,
    });
    expect(rows.length + missing.length).toBe(total);
    expect(rows).toEqual([{ symbol: 'AAA', name: 'AAA Works', yearTo: '2026-03-31', growth: 20, profit: 12 }]);
    expect(missing.map(({ symbol, kind, why }) => [symbol, kind, why])).toEqual([
      ['BBB', 'unread', 'No accounts read in the last seven days'],
      ['CCC', 'thin', 'SEC records do not point to one company'],
      ['DDD', 'thin', 'No recent full year in US dollars'],
      ['EEE', 'thin', 'Its yearly report gives neither figure'],
      ['5801.T', 'elsewhere', 'Listed in Tokyo, not read from SEC'],
    ]);
  });

  it('never divides the final profit by sales, which a sold part of the company would make wrong', () => {
    const { rows } = themeAccounts([named('AAA')], { AAA: reading({ operatingMargin: null, netIncome: 900, revenue: 1_000 }) });
    expect(rows[0]).toMatchObject({ growth: 20, profit: null });
  });

  it('leaves out a margin from another filing than the year shown', () => {
    const kept = reading();
    kept.figures!.marginFiling!.filed = '2025-05-20';
    expect(themeAccounts([named('AAA')], { AAA: kept }).rows[0]!.profit).toBeNull();
  });

  it('gives the first and last day the rows were read, in Sydney', () => {
    const { read } = themeAccounts(['AAA', 'BBB'].map(named), { AAA: reading({}, '2026-12-29T20:00:00Z'), BBB: reading({}, '2026-12-26T03:00:00Z') });
    expect(read).toEqual({ from: '2026-12-26', to: '2026-12-30' });
    expect(themeAccounts([named('AAA')], { AAA: undefined }).read).toBeNull();
  });
});

describe('readThemeAccounts', () => {
  it('finds a company kept on the shared board and one kept on its own, and leaves out a reading a week old', async () => {
    store.set('sec:fundamentals:v1', { AAA: reading(), CCC: reading({}, '2026-12-20T00:00:00Z') });
    store.set('sec:company:v1:BBB', reading({ revenueGrowth: -11 }));
    const accounts = await readThemeAccounts(['AAA', 'BBB', 'CCC'].map(named), NOW);
    expect(accounts!.rows.map(({ symbol, growth }) => [symbol, growth])).toEqual([['AAA', 20], ['BBB', -11]]);
    expect(accounts!.missing.map(({ symbol, kind }) => [symbol, kind])).toEqual([['CCC', 'unread']]);
  });

  it('asks for the whole theme at one moment, so the store is sent one request', async () => {
    const reads = readThemeAccounts(['AAA', 'BBB', '5801.T'].map(named), NOW);
    expect(asked).toEqual(['sec:fundamentals:v1', 'sec:company:v1:AAA', 'sec:company:v1:BBB']);
    await reads;
  });

  it('is a failed read, not a theme with no figures, when the store cannot be read', async () => {
    broken = true;
    expect(await readThemeAccounts([named('AAA')], NOW)).toBeNull();
  });
});
