import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const mocks = vi.hoisted(() => ({ client: vi.fn(), snapshot: vi.fn() }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ mode: 'demo', unavailable: false, signals: [], portfolio: [], watchlist: [] }) }));
vi.mock('@/lib/market-context-live', () => ({ getMarketContextLive: mocks.snapshot }));
vi.mock('@/lib/calendar-live', () => ({ getCalendarEventsLive: async () => null }));
vi.mock('@/lib/market-story/crossovers', () => ({ readCrossovers: async () => ({ status: 'unconfigured', crossovers: [] }) }));
vi.mock('@/lib/market-story/world-event-cache', () => ({ readWorldEventCandidates: async () => [] }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: mocks.client }));

import { GET } from '../route';

describe('market story news read', () => {
  beforeEach(() => {
    mocks.client.mockReset();
    mocks.snapshot.mockResolvedValue(null);
  });

  it('bounds the read before the daily cap, even when the next session has begun but prices have not advanced', async () => {
    const now = '2026-12-28T15:00:00.000Z';
    const day = '2026-12-24';
    mocks.snapshot.mockResolvedValueOnce({
      source: 'live', capturedAt: now, days: { sp500: day, nasdaq: day, dow: day }, movingAt: {},
      sp500ChangePct: 0.7, nasdaqChangePct: 0.6, dowChangePct: 0.9,
    });
    const report = (title: string, published_at: string) => ({ title, published_at, source: 'Wire', url: 'https://example.com/' + title });
    const close = report('Nasdaq', '2026-12-24T18:00:00.000Z');
    const later = Array.from({ length: 201 }, (_, i) => report('later-' + i, '2026-12-24T18:01:00.000Z'));
    const sunday = report('Sunday', '2026-12-27T02:52:00.000Z');
    mocks.client.mockResolvedValue(fakeSupabase({ news_items: [close, ...later, sunday], ticker_news_map: [] }));
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(now));
      const response = await GET(new Request('http://localhost/api/market-story'));
      const body = await response.json();
      expect(body.now).toBe(now);
      expect(body.previousCloseAt).toBe('2026-12-23T21:00:00.000Z');
      expect(body.headlines).toEqual([{ headline: close.title, source: close.source, url: close.url, at: close.published_at, tickers: [] }]);
      expect(body.newsNotes).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('names the news read as unavailable when storage is not configured', async () => {
    mocks.client.mockResolvedValue(null);
    const response = await GET(new Request('http://localhost/api/market-story'));
    expect((await response.json()).newsNotes).toEqual([{ kind: 'all' }]);
  });

  it('marks failed day queries as unread instead of claiming an empty day', async () => {
    const query = { select: vi.fn(), gte: vi.fn(), lt: vi.fn(), order: vi.fn(), limit: vi.fn() };
    query.select.mockReturnValue(query);
    query.gte.mockReturnValue(query);
    query.lt.mockReturnValue(query);
    query.order.mockReturnValue(query);
    query.limit.mockResolvedValue({ data: null, error: { message: 'private provider detail' } });
    mocks.client.mockResolvedValue({ from: () => query });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const response = await GET(new Request('http://localhost/api/market-story'));
      const body = await response.json();
      expect(body.headlines).toEqual([]);
      expect(body.newsNotes.length).toBeGreaterThan(0);
      expect(body.newsNotes.every((note: { kind: string }) => note.kind === 'unread')).toBe(true);
      expect(JSON.stringify(body)).not.toContain('private provider detail');
    } finally {
      log.mockRestore();
    }
  });
});
