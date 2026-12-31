import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { lookupMarketQuoteUncached } from '@/lib/market/quote';
import { quoteWhen } from '@/lib/price-as-of';
import { resetCacheForTests } from '@/lib/cache';

const NOW = new Date('2026-12-29T18:00:00Z');
const OLD_CLOSE = Math.floor(Date.parse('2026-12-23T21:00:00Z') / 1000);

function chart(close: number | null) {
  return { chart: { result: [{
    meta: { symbol: 'NVDA', shortName: 'NVIDIA Corporation', currency: 'USD', exchangeName: 'NMS' },
    timestamp: [OLD_CLOSE],
    indicators: { quote: [{ close: [close] }] },
  }] } };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv('UPSTASH_REDIS_REST_URL', '');
  vi.stubEnv('UPSTASH_REDIS_REST_TOKEN', '');
  vi.stubEnv('KV_REST_API_URL', '');
  vi.stubEnv('KV_REST_API_TOKEN', '');
  vi.setSystemTime(NOW);
  resetCacheForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  resetCacheForTests();
});

it('keeps an older close on its market day even when retrieved now', async () => {
  const fetched = vi.fn(async () => new Response(JSON.stringify(chart(188))));
  vi.stubGlobal('fetch', fetched);
  const quote = await lookupMarketQuoteUncached('NVDA');
  expect(quote).toMatchObject({ valid: true, price: 188, asOf: null, sessionDate: '2026-12-23', changePercent: null });
  expect(quoteWhen({ symbol: 'NVDA', asOf: quote.asOf, sessionDate: quote.sessionDate }, NOW)).toEqual({
    live: false, at: expect.stringContaining('23 Dec'),
  });
  expect(fetched).toHaveBeenCalledTimes(1);
});

it('does not invent a price or time when both source reads lack a dated close', async () => {
  const fetched = vi.fn(async () => new Response(JSON.stringify(chart(null))));
  vi.stubGlobal('fetch', fetched);
  const quote = await lookupMarketQuoteUncached('NVDA');
  expect(quote).toMatchObject({ valid: false, price: null, changePercent: null });
  expect(quoteWhen({ symbol: 'NVDA', asOf: quote.asOf, sessionDate: quote.sessionDate }, NOW)).toEqual({
    live: false, at: 'its last close',
  });
  expect(fetched).toHaveBeenCalledTimes(2);
});
