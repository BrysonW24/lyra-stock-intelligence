import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = vi.hoisted(() => new Map<string, { value: unknown; seconds: number }>());
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.get(key)?.value ?? null,
  cacheSet: async (key: string, value: unknown, seconds: number) => {
    store.set(key, { value, seconds });
    return true;
  },
}));

import { fundFigures, readFundList } from '@/lib/market/etf-figures';
import { LISTED_FUNDS, type ListedFund } from '@/lib/market/etf-list';

const DAY = 86_400;
const END = Date.UTC(2026, 11, 31, 20) / 1000;
/** Saturday in both markets, so the last day is finished. */
const NOW = Date.UTC(2027, 0, 2, 6);
const VOO: ListedFund = { symbol: 'VOO', name: 'A fund', angle: 'broad' };

/** One close a day for `years`, oldest first: `close(daysBack)`. */
function answer(symbol: string, years: number, close: (daysBack: number) => number, paid: Array<[daysBack: number, amount: number]> = []) {
  const days = Math.round(years * 365.25);
  const back = Array.from({ length: days + 1 }, (_, at) => days - at);
  const closes = back.map(close);
  return {
    chart: {
      result: [
        {
          meta: { symbol, exchangeTimezoneName: 'America/New_York' },
          timestamp: back.map((ago) => END - ago * DAY),
          events: { dividends: Object.fromEntries(paid.map(([ago, amount]) => [String(END - ago * DAY), { amount, date: END - ago * DAY }])) },
          indicators: { quote: [{ close: closes }], adjclose: [{ adjclose: closes }] },
        },
      ],
    },
  };
}

beforeEach(() => store.clear());

describe('a fund on the ETF list', () => {
  it('works out a steady 10% a year as 10% over one, three and five years', () => {
    const figures = fundFigures(VOO, answer('VOO', 5, (ago) => 100 * Math.pow(1.1, -ago / 365.25)), NOW / 1000)!;
    expect(figures.oneYear).toBeCloseTo(10, 0);
    expect(figures.threeYears).toBeCloseTo(10, 0);
    expect(figures.fiveYears).toBeCloseTo(10, 0);
    expect(figures.worstFall).toBe(0);
    expect(figures.day).toBe('2026-12-31');
    expect(figures.line[0]).toBe(100);
  });

  it('gives no five-year figure to a fund that has not traded for five years', () => {
    const figures = fundFigures(VOO, answer('VOO', 4, () => 50), NOW / 1000)!;
    expect(figures.fiveYears).toBeNull();
    expect(figures.threeYears).toBe(0);
  });

  it('measures the worst fall from the high before it', () => {
    const figures = fundFigures(VOO, answer('VOO', 5, (ago) => (ago > 900 ? 100 : ago > 600 ? 60 : 120)), NOW / 1000)!;
    expect(figures.worstFall).toBe(-40);
  });

  it('counts only the last year of payouts, against the latest close', () => {
    const figures = fundFigures(VOO, answer('VOO', 5, () => 100, [[30, 1], [200, 2], [400, 9]]), NOW / 1000)!;
    expect(figures.payout).toBe(3);
  });

  it('refuses an answer for another name', () => {
    expect(fundFigures(VOO, answer('VTI', 5, () => 100), NOW / 1000)).toBeNull();
    expect(fundFigures(VOO, null, NOW / 1000)).toBeNull();
  });
});

describe('the whole list', () => {
  const named = (url: unknown) => decodeURIComponent(String(url).split('/chart/')[1]!.split('?')[0]!);

  it('reads every fund once, then keeps the answer', async () => {
    const source = vi.fn(async (url: string | URL | Request) => Response.json(answer(named(url), 5, () => 100)));
    const list = await readFundList(source as typeof fetch, () => NOW);
    expect(list!.funds.map((fund) => fund.symbol)).toEqual(LISTED_FUNDS.map((fund) => fund.symbol));
    expect(list!.missed).toBe(0);
    await readFundList(source as typeof fetch, () => NOW);
    expect(source).toHaveBeenCalledTimes(LISTED_FUNDS.length);
  });

  it('shows the rest when one does not answer, and asks again soon', async () => {
    const source = async (url: string | URL | Request) => (named(url) === 'QQQ' ? new Response('no', { status: 500 }) : Response.json(answer(named(url), 5, () => 100)));
    const list = await readFundList(source as typeof fetch, () => NOW);
    expect(list!.missed).toBe(1);
    expect([...store.values()][0]!.seconds).toBe(600);
  });

  it('stops early and keeps nothing when the source is down', async () => {
    const source = vi.fn(async () => new Response('no', { status: 500 }));
    expect(await readFundList(source as typeof fetch, () => NOW)).toBeNull();
    expect(source.mock.calls.length).toBeLessThan(LISTED_FUNDS.length);
    expect(store.size).toBe(0);
  });
});
