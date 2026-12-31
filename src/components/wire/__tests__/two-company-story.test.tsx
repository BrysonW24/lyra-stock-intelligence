// @vitest-environment jsdom
/** Latest news: a story about two companies is found under either, and the page says when its news is only the newest part. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveWire } from '@/components/LiveWire';
import { alsoWords, isAbout } from '@/components/wire/words';
import { buildLiveWire, type FeedItem } from '@/lib/feed';
import { demoIntelligenceFeed } from '@/lib/intelligence';
import { getIntelligenceLive } from '@/lib/intelligence-live';
import { disputedStories } from '@/lib/news/one-story-once';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ client: null as unknown }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.client }));
afterEach(cleanup);

const DAY = '2026-12-24';
const story = (headline: string, tickers: string[], path = '11') => ({
  ...demoIntelligenceFeed[0]!, headline, tickers, publishedAt: `${DAY}T01:00:00Z`, sourceName: 'North', sourceUrl: `https://north.example/articles/${path}`,
});
const wire = (...stories: ReturnType<typeof story>[]) => buildLiveWire([], stories, [], false, false, false, false, DAY);
const PAGE = { zone: 'Australia/Sydney', todayIso: DAY };

describe('a story about two companies', () => {
  const items = wire(story('Chip makers agree a supply deal', ['NVDA', 'AMD']), story('A bakery opens in Hobart', ['BKRY'], '12'));

  it.each(['NVDA', 'AMD'])('is under My names for a reader who has only %s', (symbol) => {
    render(<LiveWire items={items} book={{ mode: 'account', symbols: [symbol] }} {...PAGE} />);
    fireEvent.click(screen.getByRole('button', { name: 'My names' }));
    expect(screen.getByRole('link', { name: /supply deal/ }).textContent).toContain('Also AMD');
    expect(screen.queryByText(/bakery/)).toBeNull();
  });

  it('is one row, and a story about one company says nothing more', () => {
    render(<LiveWire items={items} {...PAGE} />);
    expect(screen.getAllByText(/supply deal/)).toHaveLength(1);
    expect(screen.getByRole('link', { name: /bakery/ }).textContent).not.toContain('Also');
  });

  it('names three others at most, then how many more', () => {
    const [item] = wire(story('A fund adds six companies', ['A', 'B', 'C', 'D', 'E', 'F']));
    expect(alsoWords(item!)).toBe('Also B, C, D and 2 more');
    expect([isAbout(item!, ['F']), isAbout(item!, ['Z'])]).toEqual([true, false]);
    expect(isAbout({ ticker: undefined } as FeedItem, ['Z'])).toBe(false);
  });
});

describe('what the page leaves off', () => {
  const NEWEST = /^News comes from the newest 240 stored stories/;

  it('says the news stops at the newest stories only when the read was full', async () => {
    const stored = (count: number) => {
      const rows = Array.from({ length: count }, (_, i) => ({ id: `n${i}`, headline: `Micron item ${i}`, source: 'Wire', url: `https://x.example/${i}`, published_at: `${DAY}T00:00:00Z` }));
      held.client = fakeSupabase({ news_tag_snapshot: [], news_items: rows, ticker_news_map: rows.map((row) => ({ ...row, ticker: 'MU' })), hype_scores: [] });
      return getIntelligenceLive();
    };
    expect((await stored(300)).newestOnly).toBe(240);
    expect(await stored(3)).not.toHaveProperty('newestOnly');
    const items = wire(story('A bakery opens in Hobart', ['BKRY']));
    render(<LiveWire items={items} newestOnly={240} {...PAGE} />);
    expect(screen.getByText(NEWEST)).toBeTruthy();
    cleanup();
    render(<LiveWire items={items} {...PAGE} />);
    expect(screen.queryByText(NEWEST)).toBeNull();
  });

  it('says when a correction and what it corrects carry one time, with the way to the publisher', () => {
    const feed = [story('Micron ships 80 units today', ['MU']), story('Correction: Micron ships 8 units today', ['MU'])];
    expect(wire(...feed)).toEqual([]);
    const disputed = disputedStories(feed);
    expect(disputed).toEqual([{ name: 'North', url: 'https://north.example/articles/11', publishedAt: `${DAY}T01:00:00Z`, symbols: ['MU'] }]);
    const shown = (symbol: string) => {
      cleanup();
      render(<LiveWire items={wire(story('A bakery opens in Hobart', ['BKRY'], '12'))} disputed={disputed} book={{ mode: 'account', symbols: [symbol] }} {...PAGE} />);
      fireEvent.click(screen.getByRole('button', { name: 'My names' }));
      return screen.queryByText(/^A report is left out here:/) !== null;
    };
    expect([shown('MU'), shown('BKRY')]).toEqual([true, false]);
    cleanup();
    // A new visit, by a link. On the same visit "My names" would still be chosen: Back keeps it (use-kept-choice.ts).
    window.history.pushState(null, '', window.location.href);
    render(<LiveWire items={wire(story('A bakery opens in Hobart', ['BKRY'], '12'))} disputed={disputed} {...PAGE} />);
    expect(screen.getByText(/^A report is left out here:/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /^MU · North/ }).getAttribute('href')).toBe('https://north.example/articles/11');
  });
});
