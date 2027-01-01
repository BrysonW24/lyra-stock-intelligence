// @vitest-environment jsdom
/** "In the news" on the stock page with its count (mockups/news-coverage-v3.html, frames 1, 1b, 6a and 6d). */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StockTalk } from '@/components/tickers/StockTalk';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import { countRows, LOUD, NOW, refusing, storyRows } from './talk-fixtures';

const held = vi.hoisted(() => ({ counts: null as unknown, stories: null as unknown }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.stories, createSupabaseServiceClient: () => held.counts }));

const draw = async (symbol = 'NVDA') => render(<>{await StockTalk({ symbol, now: NOW })}</>);
const line = () => document.querySelector('[data-talk-line]')!.textContent;
const day = () => screen.getByRole('slider', { name: 'Unusual day to read' });
const headlines = () => within(screen.getByRole('list', { name: /^Headlines, / })).queryAllByRole('link').map((link) => link.textContent);

beforeEach(() => {
  held.counts = fakeSupabase({ company_story_days: countRows('NVDA', 3, LOUD) });
  held.stories = fakeSupabase(storyRows());
});
afterEach(cleanup);

describe('In the news on the stock page, with its count', () => {
  it('opens on the last day counted, against its usual, with the three newest headlines and each with its own date', async () => {
    await draw();
    expect(line()).toBe('3 stories on 22 Dec, as usual');
    expect(headlines()).toEqual(['Ward 2026-12-23 item 1Ward · 23 Dec, 9:01am', 'Ward 2026-12-23 item 0Ward · 23 Dec, 9:00am', 'Lantern 2026-12-22 item 2Lantern · 22 Dec, 9:02am']);
    expect(screen.getByRole('link', { name: 'All coverage' }).getAttribute('href')).toBe('/tickers/NVDA/coverage');
    expect(screen.getByRole('list', { name: 'What the marks mean' }).textContent).toBe('Unusual dayUsual, 3Not read yet');
    // The picture says every unusual day aloud, and never calls one good or bad.
    expect(screen.getByRole('img').getAttribute('aria-label')).toBe('Stories about NVDA a day over 3 months. 21 stories on 20 Nov, 20 stories on 17 Dec, 3 stories on 22 Dec. Usually 3.');
  });

  it('follows the day picked: its count, its usual and its headlines, which are not kept for good', async () => {
    await draw();
    fireEvent.keyDown(day(), { key: 'ArrowLeft' });
    expect(line()).toBe('20 stories on 17 Dec, usually 3');
    expect(headlines()).toHaveLength(3);
    expect(headlines().every((one) => one!.includes('17 Dec'))).toBe(true);
    expect(day().getAttribute('aria-valuetext')).toBe('20 stories, 17 Dec');
    fireEvent.keyDown(day(), { key: 'Home' });
    expect(line()).toBe('21 stories on 20 Nov, usually 3');
    expect(screen.getByText('The headlines from 20 Nov are no longer kept')).toBeTruthy();
    fireEvent.keyDown(day(), { key: 'End' });
    expect(line()).toBe('3 stories on 22 Dec, as usual');
  });

  it('does not call a count newer than the headline read expired', async () => {
    held.stories = fakeSupabase({ hype_scores: [{ ticker: 'NVDA', computed_at: '2026-12-16T18:00:00Z' }], ticker_news_map: [] });
    await draw();
    fireEvent.keyDown(day(), { key: 'ArrowLeft' });
    expect(line()).toBe('20 stories on 17 Dec, usually 3');
    expect(screen.queryByText(/17 Dec are no longer kept/)).toBeNull();
    expect(screen.getByText('No recent headline dates available')).toBeTruthy();
  });

  it('shows a day that was not read as a gap, and draws no bar for it', async () => {
    await draw();
    expect([...document.querySelectorAll('[data-not-read]')].map((gap) => gap.getAttribute('data-not-read'))).toEqual(['1']);
    expect(document.querySelector('[data-talk-bars]')!.getAttribute('data-talk-bars')).toBe('90');
  });

  it('says how far along the count is until a usual can show, and marks nothing', async () => {
    held.counts = fakeSupabase({ company_story_days: countRows('NVDA', 3, LOUD, 20) });
    await draw();
    expect(line()).toBe('3 stories on 22 Dec, no usual yet');
    expect(screen.getByText('A usual shows from day 84 of counting, and this is day 20.')).toBeTruthy();
    expect(screen.queryByText('Unusual day')).toBeNull();
    // One day can be picked, so there is nothing to slide between.
    expect(screen.queryByRole('slider')).toBeNull();
  });

  it.each(['MCHP', 'PTC', 'ENTG'])('limits an empty headline result for %s to the seven dates read', async (symbol) => {
    held.counts = fakeSupabase({ company_story_days: countRows(symbol, 0) });
    // 23 Dec UTC is still 22 Dec in New York. The read covers 16 through 22 Dec.
    held.stories = fakeSupabase({ hype_scores: [{ ticker: symbol, computed_at: '2026-12-23T02:00:00Z' }], ticker_news_map: [] });
    await draw(symbol);
    expect(screen.getByText('No matching headlines for the 7 days read.')).toBeTruthy();
    expect(screen.queryByText(/10 days/)).toBeNull();
  });

  it.each([{ scores: [] }, { scores: [{ ticker: 'NVDA', computed_at: '2026-12-01T12:00:00Z' }] }])(
    'does not claim zero headlines without a retained read', async ({ scores }) => {
      held.stories = fakeSupabase({ hype_scores: scores, ticker_news_map: [] });
      await draw();
      expect(screen.getByText('No recent headline dates available')).toBeTruthy();
      expect(screen.queryByText('No headlines to show')).toBeNull();
    },
  );

  it('keeps the counts when the headlines did not load, and offers to try again', async () => {
    held.stories = refusing({ message: 'timeout' });
    await draw();
    expect(line()).toBe('3 stories on 22 Dec, as usual');
    expect(screen.getByText('The headlines did not load')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Try again/ })).toBeTruthy();
  });

  it('draws nothing where the name is not counted or the count did not load, so the page keeps the card it had', async () => {
    expect(await StockTalk({ symbol: 'ZZZ', now: NOW })).toBeNull();
    held.counts = refusing({ message: 'timeout' });
    expect(await StockTalk({ symbol: 'NVDA', now: NOW })).toBeNull();
    held.counts = refusing({ code: '42P01', message: 'relation does not exist' });
    expect(await StockTalk({ symbol: 'NVDA', now: NOW })).toBeNull();
    held.counts = null;
    expect(await StockTalk({ symbol: 'NVDA', now: NOW })).toBeNull();
  });

  it('shows the days since a count fell behind as not read, up to yesterday', async () => {
    held.counts = fakeSupabase({ company_story_days: countRows('NVDA', 3, LOUD).filter((row) => row.day < '2026-12-18') });
    await draw();
    expect(line()).toBe('20 stories on 17 Dec, usually 3');
    expect([...document.querySelectorAll('[data-not-read]')].map((gap) => gap.getAttribute('data-not-read'))).toEqual(['1', '5']);
  });
});
