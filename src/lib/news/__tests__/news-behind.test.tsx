// @vitest-environment jsdom
/** A read that did not take all of one company's news leaves its last whole read standing, and its page says so. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { TickerNews } from '@/components/tickers/TickerNews';
import { demoDashboardData } from '@/lib/demo-data';
import { readCompanyNews, withCompanyNews } from '@/lib/news/company-news';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.client }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/tickers/OKTA' }));
afterEach(cleanup);

/** 6:40pm on 25 Dec in New York, and the same read a moment later for the next company. */
const FIRST = '2026-12-25T23:40:00Z';
const MOMENT_LATER = '2026-12-25T23:40:02Z';
const NEXT_DAY = '2026-12-26T23:40:00Z';
const story = { id: 'a', headline: 'Okta opens an office in Perth', source: 'North', url: 'https://north.example/articles/1', published_at: '2026-12-25T20:00:00Z' };

/** The card on Okta's page, when Okta's last whole read was `okta` and another company's was `other`. */
async function card(okta: string | null, other: string, stories = [story]) {
  held.client = fakeSupabase({
    news_items: stories,
    ticker_news_map: stories.map((row) => ({ ...row, ticker: 'OKTA' })),
    hype_scores: [...(okta ? [{ ticker: 'OKTA', recent_count: stories.length, computed_at: okta }] : []), { ticker: 'MU', recent_count: 3, computed_at: other }],
  });
  const news = withCompanyNews('OKTA', { feed: [], source: 'live' }, await readCompanyNews('OKTA'));
  const { container } = render(<TickerNews signal={{ ...demoDashboardData.signals[0]!, symbol: 'OKTA' }} {...news} pageMode="supabase" />);
  return container.textContent!;
}
const SAID = 'Lyra last read all of OKTA’s news on 25 Dec, 6:40pm, New York time, so newer stories may be missing.';

describe('a company whose news is behind the others', () => {
  it('keeps its stories and says when all of its news was last read', async () => {
    const text = await card(FIRST, NEXT_DAY);
    expect(text).toContain('Okta opens an office in Perth');
    expect(text).toContain(SAID);
  });

  it('says so beside "found no story" too', async () => {
    const text = await card(FIRST, NEXT_DAY, []);
    expect(text).toContain('no story it could be sure is about OKTA in the 7 days to 25 Dec, 6:40pm');
    expect(text).toContain(SAID);
  });

  it('says nothing when both were read in one go, or when this company has never been read', async () => {
    expect(await card(FIRST, MOMENT_LATER)).not.toContain('may be missing');
    cleanup();
    expect(await card(NEXT_DAY, FIRST)).not.toContain('may be missing');
    cleanup();
    expect(await card(null, FIRST)).not.toContain('may be missing');
    expect(screen.getByText('Okta opens an office in Perth')).toBeTruthy();
  });

  it("dates GOOG by GOOGL's read, which counts for both shares, and never by an old row of its own", async () => {
    const reads = (googl: string) => {
      held.client = fakeSupabase({
        news_items: [], ticker_news_map: [],
        hype_scores: [{ ticker: 'GOOG', recent_count: 1, computed_at: '2026-12-20T23:40:00Z' }, { ticker: 'GOOGL', recent_count: 4, computed_at: googl }, { ticker: 'MU', recent_count: 3, computed_at: NEXT_DAY }],
      });
      return readCompanyNews('GOOG');
    };
    expect(await reads(NEXT_DAY)).toEqual({ status: 'read', stories: [], readAt: NEXT_DAY });
    expect(await reads(FIRST)).toEqual({ status: 'read', stories: [], readAt: FIRST, behind: true });
  });
});
