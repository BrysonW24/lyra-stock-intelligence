import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, events, news, funds } = vi.hoisted(() => ({
  client: vi.fn(async (): Promise<unknown> => ({})), events: vi.fn(), news: vi.fn(), funds: vi.fn(),
}));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: client }));
vi.mock('@/components/tickers/read-events', () => ({ eventsNow: events }));
vi.mock('@/lib/news/company-news', () => ({ readCompanyNews: news }));
vi.mock('@/lib/investor-filings', () => ({ getInvestorsRead: funds }));
vi.mock('@/lib/retired-symbols', () => ({ isRetired: async (symbol: string) => symbol === 'ANSS' }));

import { POST } from '../route';

const ask = async (symbols: string[]) => (await POST(new NextRequest('http://localhost/api/research/evidence', { method: 'POST', body: JSON.stringify({ symbols }) }))).json();
const filing = { id: 'deal:1', kind: 'deal', title: 'Filed about a deal', meta: '', href: 'https://www.sec.gov/1', day: '2026-12-24', dated: null };
const story = { id: 'n1', headline: 'A headline', sourceName: 'Reuters', sourceUrl: 'https://example.com/a', publishedAt: '2026-12-30T01:00:00Z' };

beforeEach(() => {
  client.mockResolvedValue({});
  events.mockReset().mockResolvedValue({ items: [filing], failed: [], cut: false, filings: 'read' });
  news.mockReset().mockResolvedValue({ status: 'read', stories: [story], readAt: new Date().toISOString() });
  funds.mockReset().mockResolvedValue({ investors: [], failed: false, connected: true });
});

describe('evidence by ticker', () => {
  it('brings back filings and headlines with their source, day and link, and what was read', async () => {
    const { stored, evidence } = await ask(['AMD']);
    expect(stored).toBe(true);
    expect(evidence.AMD.items).toEqual([
      { id: 'deal:1', title: 'Filed about a deal', source: 'SEC filing', day: '2026-12-24', href: 'https://www.sec.gov/1' },
      { id: 'headline:https://example.com/a', title: 'A headline', source: 'Headline, Reuters', day: '2026-12-30', href: 'https://example.com/a' },
    ]);
    expect(evidence.AMD).toMatchObject({ read: ['filings', 'insider purchases', 'contracts', 'fund changes', 'headlines'], failed: [] });
  });

  it('names what was not read, and never calls it read', async () => {
    events.mockResolvedValue({ items: [], failed: ['contracts'], cut: false, filings: 'unread', old: [{ kind: 'insider purchases', day: '2026-12-20' }] });
    news.mockResolvedValue({ status: 'unavailable' });
    funds.mockResolvedValue({ investors: [], failed: true, connected: true });
    expect((await ask(['AMD'])).evidence.AMD).toEqual({ items: [], read: [], failed: ['filings', 'insider purchases', 'contracts', 'fund changes', 'headlines'] });
  });

  it('counts headlines last read days ago as not read, and says nothing of headlines never read', async () => {
    news.mockResolvedValue({ status: 'read', stories: [], readAt: '2026-01-01T00:00:00Z' });
    expect((await ask(['AMD'])).evidence.AMD.failed).toEqual(['headlines']);
    news.mockResolvedValue({ status: 'read', stories: [], readAt: null });
    const { read, failed } = (await ask(['AMD'])).evidence.AMD;
    expect([...read, ...failed]).not.toContain('headlines');
  });

  it('asks nothing of the US stores for an Australian company, nor of any for a retired one', async () => {
    const { evidence } = await ask(['BHP.AX', 'ANSS']);
    expect(events).not.toHaveBeenCalled();
    expect(evidence['BHP.AX'].read).toEqual(['headlines']);
    expect(evidence.ANSS).toEqual({ items: [], read: [], failed: [] });
    expect(news).toHaveBeenCalledTimes(1);
  });

  it('says when this copy stores nothing', async () => {
    client.mockResolvedValue(null);
    expect(await ask(['AMD'])).toEqual({ stored: false, evidence: {} });
  });
});
