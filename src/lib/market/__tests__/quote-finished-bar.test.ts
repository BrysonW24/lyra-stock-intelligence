import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lookupMarketQuoteUncached } from '@/lib/market/quote';

const stamp = (iso: string) => Date.parse(iso) / 1000;
const reply = (symbol: string, timestamps: number[], closes: number[], zone?: string) => Response.json({
  chart: { result: [{
    meta: {
      symbol, currency: symbol.endsWith('.AX') ? 'AUD' : 'USD',
      longName: symbol === 'AAPL' ? 'Apple Inc.' : 'BHP Group Limited',
      exchangeTimezoneName: zone,
      regularMarketPrice: 999,
      regularMarketTime: '2026-12-29T25:00:00Z', // not Unix seconds: no trusted live quote
    },
    timestamp: timestamps,
    indicators: { quote: [{ close: closes }] },
  }] },
});

// This exercises only the Yahoo 1d fallback; no source, Redis or market account is contacted.
describe('a chart bar is not a finished exchange close while the session is open', () => {
  beforeEach(() => {
    vi.useFakeTimers();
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
    ['AAPL', '2026-12-23T17:00:00Z', '2026-12-22T14:30:00Z', '2026-12-23T14:30:00Z', '2026-12-22'],
    ['BHP.AX', '2026-12-29T02:00:00Z', '2026-12-23T23:00:00Z', '2026-12-28T23:00:00Z', '2026-12-24'],
  ])('uses %s last finished bar rather than a still-forming bar', async (symbol, now, prior, open, day) => {
    vi.setSystemTime(new Date(now));
    vi.stubGlobal('fetch', vi.fn(async () => reply(symbol, [stamp(prior), stamp(open)], [100, 999])));
    const quote = await lookupMarketQuoteUncached(symbol);
    expect(quote).toMatchObject({ valid: true, symbol, price: 100, sessionDate: day, source: 'Yahoo Finance' });
    expect(quote.asOf).toBeNull();
    expect(quote.changePercent).toBeNull();
  });

  it('withholds a current unfinished bar when no finished bar was returned', async () => {
    vi.setSystemTime(new Date('2026-12-23T17:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(async () => reply('AAPL', [stamp('2026-12-23T14:30:00Z')], [999])));
    expect(await lookupMarketQuoteUncached('AAPL')).toMatchObject({ valid: false, price: null });
  });

  it('uses the listing zone when the source zone is malformed', async () => {
    vi.setSystemTime(new Date('2026-12-29T18:00:00Z'));
    vi.stubGlobal('fetch', vi.fn(async () => reply('AAPL', [stamp('2026-12-23T00:30:00Z')], [101], 'Invalid/Zone')));
    expect(await lookupMarketQuoteUncached('AAPL')).toMatchObject({ valid: true, price: 101, sessionDate: '2026-12-22' });
  });
});
