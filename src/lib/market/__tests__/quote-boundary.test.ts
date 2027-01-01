import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupMarketQuoteUncached } from '@/lib/market/quote';

// Synthetic source replies. Yahoo's contract here is Unix seconds, never a text clock.
const NOW = new Date('2026-12-14T12:00:00Z');
const us = Date.parse('2026-12-11T00:30:00Z') / 1000; // Thu 10 Dec in New York.
const au = Date.parse('2026-12-10T14:30:00Z') / 1000; // Fri 11 Dec in Sydney.
const chart = (symbol: string, regularMarketTime: unknown, timestamp: unknown[] = [], closes: unknown[] = []) => ({
  chart: { result: [{
    meta: { symbol, currency: symbol.endsWith('.AX') ? 'AUD' : 'USD',
      exchangeTimezoneName: symbol.endsWith('.AX') ? 'Australia/Sydney' : 'America/New_York',
      longName: symbol === 'AAPL' ? 'Apple Inc.' : 'BHP Group Limited',
      regularMarketPrice: 999, regularMarketTime },
    timestamp, indicators: { quote: [{ close: closes }] },
  }] },
});

describe('quote source clock and exchange date boundary', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
    vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
    vi.stubEnv('KV_REST_API_URL', '');
    vi.stubEnv('KV_REST_API_TOKEN', '');
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it.each([
    ['AAPL', us, '2026-12-10'],
    ['BHP.AX', au, '2026-12-11'],
  ])('uses the exchange day of a dated %s bar, not UTC retrieval day', async (symbol, stamp, day) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(chart(symbol, '2026-12-14T24:00:00Z', [stamp], [100]))));
    const quote = await lookupMarketQuoteUncached(symbol);
    expect(quote).toMatchObject({ valid: true, price: 100, sessionDate: day, source: 'Yahoo Finance' });
    expect(quote.asOf).toBeNull();
    expect(quote.changePercent).toBeNull();
  });

  it('refuses impossible text clocks and malformed bars when no dated fallback exists', async () => {
    const fetchMock = vi.fn(async () => Response.json(chart('AAPL', '2026-12-14T24:00:00Z',
      ['2026-12-14T25:00:00Z', '2026-02-30T12:00:00Z'], [999, 888])));
    vi.stubGlobal('fetch', fetchMock);
    const quote = await lookupMarketQuoteUncached('AAPL');
    expect(quote).toMatchObject({ valid: false, price: null });
    expect(quote.notFound).toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(2); // Asked twice; neither answer invents an instant.
  });

  it('uses a trusted dated bar from the second answer after an invalid clock, without a current move', async () => {
    const fetchMock = vi.fn(async () => Response.json(chart('AAPL', '2026-12-14T24:00:00Z', [us], [101])));
    fetchMock.mockImplementationOnce(async () => Response.json(chart('AAPL', '2026-12-14T24:00:00Z')));
    vi.stubGlobal('fetch', fetchMock);
    const quote = await lookupMarketQuoteUncached('AAPL');
    expect(quote).toMatchObject({ valid: true, price: 101, sessionDate: '2026-12-10', source: 'Yahoo Finance' });
    expect(quote.asOf).toBeNull();
    expect(quote.previousClose).toBeNull();
    expect(quote.changePercent).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
