// @vitest-environment jsdom
/** All coverage of one company (mockups/news-coverage-v3.html, frames 2, 2a, 2b and 3). */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Coverage } from '@/components/tickers/Coverage';
import { groupsFor } from '@/components/tickers/others-groups';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import { daysBefore } from '@/lib/news/talk';
import type { TickerSetting } from '@/types/scanner';
import { countRows, LAST, LOUD, NOW, refusing, storyRows } from './talk-fixtures';

const held = vi.hoisted(() => ({ counts: null as unknown, stories: null as unknown, doing: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => held.stories, createSupabaseServiceClient: () => held.counts }));
vi.mock('@/components/tickers/read-doing', () => ({ readDoing: held.doing }));

const ticker = (symbol: string, category = 'semiconductor') => ({ symbol, category, companyName: symbol, isActive: true, scanEnabled: true }) as unknown as TickerSetting;
const TICKERS = ['NVDA', 'AMD', 'TSM', 'CBA.AX'].map((symbol) => ticker(symbol));
const DATES = Array.from({ length: 500 }, (_, place) => daysBefore(LAST, 499 - place)).filter((day) => ![0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()));

const draw = async (symbol = 'NVDA') => render(<>{await Coverage({ symbol, tickers: TICKERS, now: NOW })}</>);
const overTime = () => screen.getByRole('region', { name: 'Stories over time' });
const rows = () => within(overTime()).getAllByRole('button').map((row) => [row.textContent, row.getAttribute('aria-expanded')]);

beforeEach(() => {
  held.counts = fakeSupabase({ company_story_days: [...countRows('NVDA', 3, LOUD), ...countRows('TSM', 6), ...countRows('ASML', 3), ...countRows('AMD', 1)] });
  held.stories = fakeSupabase(storyRows());
  held.doing.mockResolvedValue({ own: { dates: DATES, closes: DATES.map((_, place) => 100 + place / 10), lastDayFinished: true }, indexName: '', market: null, views: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('all coverage of one company', () => {
  it('leads with three months of stories under the price, and says how many days were read', async () => {
    await draw();
    expect(overTime().textContent).toContain('In 3 months250 stories');
    expect(overTime().textContent).toContain('89 of 90 days read');
    expect(within(overTime()).getAllByRole('img').map((one) => one.getAttribute('aria-label')?.split(',')[0])).toEqual(["NVDA's closing price on the same dates", 'Stories about NVDA a day']);
    // The dots mark the bars' own days and nothing else.
    expect([...document.querySelectorAll('[data-dot]')].map((dot) => dot.getAttribute('data-dot'))).toEqual(['2026-11-20', '2026-12-17']);
    expect(rows()).toEqual([['Thu 17 Dec20 stories', 'false'], ['Fri 20 Nov21 stories', 'false']]);
  });

  it('opens a day in place with three headlines, then all of them', async () => {
    await draw();
    fireEvent.click(within(overTime()).getByRole('button', { name: /^Thu 17 Dec/ }));
    const list = within(overTime()).getByRole('list', { name: 'Headlines, 17 Dec' });
    expect(within(list).getAllByRole('link')).toHaveLength(3);
    fireEvent.click(within(list).getByRole('button', { name: 'All 20 from this day' }));
    expect(within(list).getAllByRole('link')).toHaveLength(20);
    fireEvent.click(within(overTime()).getByRole('button', { name: /^Fri 20 Nov/ }));
    expect(within(overTime()).getByText('The headlines from 20 Nov are no longer kept')).toBeTruthy();
  });

  it('lets any day read be picked, and an ordinary one joins the list at the top', async () => {
    await draw();
    const slider = within(overTime()).getByRole('slider', { name: 'Day to read' });
    fireEvent.keyDown(slider, { key: 'End' });
    expect(rows()[0]).toEqual(['Tue 22 Dec3 stories, New York time', 'true']);
    expect(rows()).toHaveLength(3);
  });

  it('draws a year by the week, with no usual line, and a week with a day not read has no figure', async () => {
    await draw();
    fireEvent.click(screen.getByRole('radio', { name: '1Y' }));
    expect(overTime().textContent).toContain('In 1 year');
    expect(document.querySelector('[data-talk-bars]')!.getAttribute('data-talk-bars')).toBe('52');
    expect(document.querySelector('[data-usual]')).toBeNull();
    expect(document.querySelectorAll('[data-not-read]')).toHaveLength(1);
    expect(within(overTime()).getByRole('heading', { name: 'Weeks with an unusual day' })).toBeTruthy();
    expect(rows().map(([words]) => words)).toEqual(['16 Dec to 22 Dec34 stories', '18 Nov to 24 Nov35 stories', '4 Mar to 10 Mar30 stories']);
  });

  it('lists the headlines still kept and who ran them, and says which days they are from', async () => {
    await draw();
    const stories = screen.getByRole('region', { name: 'Stories, newest first' });
    expect(within(stories).getAllByRole('link')).toHaveLength(3);
    fireEvent.click(within(stories).getByRole('button', { name: /^All 25 stories/ }));
    expect(within(stories).getAllByRole('link')).toHaveLength(25);
    const outlets = screen.getByRole('region', { name: 'Who is talking about it' });
    expect(outlets.textContent).toContain('Stories from 16 Dec to 23 Dec');
    expect(within(outlets).getAllByRole('listitem').slice(0, 3).map((row) => row.textContent)).toEqual(['Lantern8', 'Ward8', 'Beacon4']);
    fireEvent.click(within(outlets).getByRole('button', { name: /^2 more outlets/ }));
    expect(within(outlets).getAllByRole('listitem')).toHaveLength(7);
  });

  it('gives its share of the stories about a small group, as a count and never a score', async () => {
    await draw();
    const others = screen.getByRole('region', { name: 'Against others' });
    expect(others.textContent).toContain("NVDA's share");
    expect(others.textContent).toContain('of stories about 3 names in AGI Infrastructure');
    expect(others.textContent).toContain('on the 89 days all were read');
    fireEvent.click(within(others).getByRole('radio', { name: 'Similar companies' }));
    expect(others.textContent).toContain('of stories about 3 names in Semiconductors');
    expect(within(others).getByRole('list', { name: "Each name's share" }).textContent).toMatch(/^TSM\d+%NVDA\d+%AMD\d+%$/);
    expect(others.textContent).not.toMatch(/\b(best|worst|winning|losing|positive|negative)\b/i);
  });

  it('still counts when the prices did not load', async () => {
    held.doing.mockRejectedValue(new Error('no answer'));
    await draw();
    expect(overTime().textContent).toContain('The prices did not load.');
    expect(overTime().textContent).toContain('250 stories');
  });

  it('says so where a name is not counted, was never read, or the counts did not load', async () => {
    await draw('CBA.AX');
    expect(screen.getByText('Lyra does not count stories about CBA.AX')).toBeTruthy();
    cleanup();
    await draw('ZZZ');
    expect(screen.getByText('News coverage for ZZZ is unavailable')).toBeTruthy();
    cleanup();
    held.counts = refusing({ message: 'timeout' });
    await draw();
    expect(screen.getByText('The counts did not load')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Stories, newest first' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Against others' })).toBeNull();
  });
});

describe('the names a company is set beside', () => {
  it('takes its theme and its industry, US names only, and leaves out a group of two', () => {
    expect(groupsFor('NVDA', TICKERS).map(({ id, symbols }) => [id, symbols.includes('CBA.AX'), symbols.length >= 3])).toEqual([['theme', false, true], ['industry', false, true]]);
    expect(groupsFor('AMD', [ticker('AMD'), ticker('NVDA')])).toEqual([]);
    // Two share classes are one company, counted once, under the one the page is about.
    expect(groupsFor('GOOG', ['GOOG', 'GOOGL', 'META', 'AMZN'].map((symbol) => ticker(symbol, 'mega_cap_platform'))).at(-1)!.symbols).toEqual(['GOOG', 'META', 'AMZN']);
  });
});

it('marks a displayed period with no saved counts as unavailable', async () => {
  held.counts = fakeSupabase({ company_story_days: countRows('NVDA', 0).filter(row => row.day < '2026-11-18') });
  await draw();
  fireEvent.click(within(overTime()).getByRole('radio', { name: '1M' }));
  expect(within(overTime()).getByText('Coverage unavailable')).toBeTruthy();
  expect(within(overTime()).getByText('No days in this period were read.')).toBeTruthy();
  const storyChart = within(overTime()).getAllByRole('img').at(-1)!;
  expect(storyChart.getAttribute('aria-label')).toContain('Coverage unavailable');
  expect(storyChart.getAttribute('aria-label')).not.toContain('0 stories');
});

it('distinguishes a retained count newer than the last headline read from an expired one', async () => {
  held.stories = fakeSupabase({ hype_scores: [{ ticker: 'NVDA', computed_at: '2026-12-16T18:00:00Z' }], ticker_news_map: [] });
  await draw();
  fireEvent.click(within(overTime()).getByRole('button', { name: /^Thu 17 Dec/ }));
  const latest = within(overTime()).getByRole('list', { name: 'Headlines, 17 Dec' });
  expect(within(latest).getByText(/Headline coverage unavailable for 17 Dec/)).toBeTruthy();
  expect(within(latest).queryByText(/no longer kept/)).toBeNull();
});
