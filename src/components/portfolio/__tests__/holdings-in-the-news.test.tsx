// @vitest-environment jsdom
/** "Your holdings in the news today" on Portfolio (mockups/news-coverage-v3.html, frame 5). */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HoldingsInTheNews } from '@/components/portfolio/HoldingsInTheNews';
import { readHoldingsNews } from '@/components/portfolio/read-holdings-news';
import { countRows, LAST, NOW, refusing, storyRows } from '@/components/tickers/__tests__/talk-fixtures';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';

const held = vi.hoisted(() => ({ counts: null as unknown, stories: null as unknown }));
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => held.counts }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.stories }));

const draw = async (symbols: string[], now = NOW) => render(<HoldingsInTheNews news={await readHoldingsNews(symbols, now)} />);
const links = () => screen.getAllByRole('link').map((link) => [link.getAttribute('href'), link.textContent]);

beforeEach(() => {
  held.counts = fakeSupabase({ company_story_days: [...countRows('NVDA', 3), ...countRows('AMD', 1, { [LAST]: 9 }), ...countRows('TSM', 6)] });
  held.stories = fakeSupabase(storyRows());
});
afterEach(cleanup);

describe('your holdings in the news', () => {
  it('sets each holding beside its own usual, furthest above first, with that day\'s newest headline', async () => {
    await draw(['NVDA', 'TSM', 'AMD', 'nvda']);
    expect(screen.getByRole('heading', { name: 'Your holdings in the news today' })).toBeTruthy();
    expect(screen.getByText('Stories on Tue 22 Dec, and what each usually gets')).toBeTruthy();
    expect(links()).toEqual([
      ['/tickers/AMD/coverage', expect.stringMatching(/AMD9 storiesusually 1$/)],
      ['/tickers/TSM/coverage', expect.stringMatching(/TSM6 storiesas usual$/)],
      ['/tickers/NVDA/coverage', expect.stringMatching(/NVDALantern 2026-12-22 item 2 · Lantern3 storiesas usual$/)],
    ]);
  });

  it('lists what is not counted as that, one row a reason, and never as a quiet day', async () => {
    await draw(['NVDA', 'CBA.AX', 'BHP.AX', 'WES.AX', 'MSFT']);
    expect(screen.getByText('Not counted')).toBeTruthy();
    expect(screen.getByText('CBA.AX, BHP.AX and 1 more')).toBeTruthy();
    expect(screen.getByText('No free source counts stories about ASX names yet')).toBeTruthy();
    expect(screen.getByText('Not counted that day')).toBeTruthy();
    expect(document.body.textContent).not.toContain('No stories');
  });

  it('puts the holdings past the first five in one row', async () => {
    held.counts = fakeSupabase({ company_story_days: ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG'].flatMap((symbol) => countRows(symbol, 2)) });
    await draw(['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG']);
    expect(screen.getByText('2 more holdings').closest('details')!.querySelectorAll('a')).toHaveLength(2);
  });

  it('does not call an older count today\'s, and drops one that is days old', async () => {
    await draw(['NVDA'], new Date('2026-12-24T15:00:00Z'));
    expect(screen.getByRole('heading', { name: 'Your holdings in the news' })).toBeTruthy();
    expect(await readHoldingsNews(['NVDA'], new Date('2026-12-29T15:00:00Z'))).toBeNull();
  });

  it('is left out where none is counted, and when the read fails or is slow', async () => {
    expect((await draw(['CBA.AX'])).container.innerHTML).toBe('');
    expect(await readHoldingsNews([], NOW)).toBeNull();
    held.counts = refusing({ message: 'timeout' });
    expect(await readHoldingsNews(['NVDA'], NOW)).toBeNull();
    held.counts = { from: () => { const query: object = new Proxy({}, { get: (_target, key) => (key === 'then' ? () => undefined : () => query) }); return query; } };
    expect(await readHoldingsNews(['NVDA'], NOW, 20)).toBeNull();
  });
});
