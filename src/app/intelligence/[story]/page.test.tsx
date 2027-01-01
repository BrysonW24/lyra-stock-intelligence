// @vitest-environment jsdom
/** explore-intelligence-v3.html: a story opens on its own page, and a failed read shows one red notice and nothing stale. */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import type { IntelligenceItem } from '@/lib/intelligence';
import type { IntelligenceDataset } from '@/lib/intelligence-live';
import StoryPage, { metadata } from './page';
import FeedPage from '../page';

const mocks = vi.hoisted(() => ({ stored: vi.fn(), linked: vi.fn(), news: vi.fn(), live: { current: null as null | Record<string, unknown> } }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: mocks.news }));
vi.mock('@/lib/news/stored-story', () => ({ readStoredStory: mocks.stored, readStoredDevelopment: mocks.linked }));
vi.mock('@/lib/local-day-server', () => ({ savedZone: async () => 'Australia/Sydney' }));
vi.mock('@/lib/data', async () => {
  const { demoDashboardData } = await import('@/lib/demo-data');
  return { getDashboardData: async () => ({ ...demoDashboardData, ...mocks.live.current, tickers: [...demoDashboardData.tickers, { symbol: 'ZZZ', companyName: 'Zed Systems', category: 'software', sector: 'Technology', industry: 'Software', exchange: 'NASDAQ', isActive: true }] }) };
});
vi.mock('@/lib/watch-lines', () => ({ readScanLines: async () => ({}) }));
vi.mock('@/components/AppShell', () => ({ AppShell: ({ children }: { children: ReactNode }) => <main>{children}</main> }));

const story = (over: Partial<IntelligenceItem> = {}): IntelligenceItem => ({
  id: 'live-reuters-chip-maker-beats', tickers: ['NVDA', 'ZZZ'], sourceType: 'news', sourceName: 'Reuters', sourceDomain: 'reuters.com', category: 'Earnings' as never,
  headline: 'Chip maker beats', summary: 'What the story says.', publishedAt: '2026-12-09T22:30:00Z', sentiment: 'positive', relevance: 'high', hypeImpact: 'steady',
  sourceUrl: 'https://www.reuters.com/a', sourceReadAt: '2026-12-11T22:22:00Z', ...over,
}) as IntelligenceItem;
const live = (feed: IntelligenceItem[]): IntelligenceDataset => ({ feed, hypeMap: {}, source: 'live', updatedAt: '2026-12-11T22:22:00Z' });
const open = async (id: string, names?: string, name?: string, from?: string) =>
  render(<>{await StoryPage({ params: Promise.resolve({ story: id }), searchParams: Promise.resolve({ ...(names ? { names } : {}), ...(name ? { name } : {}), ...(from ? { from } : {}) }) })}</>);
const fields = (form: HTMLFormElement | null) => [...new FormData(form ?? undefined).entries()];

beforeEach(() => {
  mocks.news.mockResolvedValue(live([story()]));
  mocks.stored.mockReset().mockResolvedValue({ status: 'read', story: null });
  mocks.linked.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  cleanup();
  mocks.live.current = null;
});

describe('/intelligence/<story>', () => {
  it('is the Story page: one heading the tab shares, its source, day and time, and a way back', async () => {
    const { container } = await open('live-reuters-chip-maker-beats');
    expect(metadata.title).toBe('Story');
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['Story']);
    // 22:30 UTC on the 9th is 9:30am on Thursday the 10th in Sydney: the row's time, one tap deeper.
    expect(container.textContent).toContain('Reuters · Thu 10 Dec, 9:30am');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/intelligence');
    expect(screen.getByRole('link', { name: 'Read at Reuters' }).getAttribute('href')).toBe('https://www.reuters.com/a');
    expect(container.textContent).toMatch(/Read Sat 12 Dec, 9:22am · Research,\snot\sadvice · How it works/);
  });

  it('names each company from the listed names, the live list over the catalogue', async () => {
    await open('live-reuters-chip-maker-beats');
    const names = within(screen.getByRole('region', { name: 'Names in this story' }));
    expect(names.getByRole('link', { name: /ZZZ.*Zed Systems/ }).getAttribute('href')).toBe('/intelligence?name=ZZZ');
    expect(names.getByRole('link', { name: /NVDA.*Nvidia/i })).toBeTruthy();
  });

  it('lists every name after Show all', async () => {
    mocks.news.mockResolvedValue(live([story({ tickers: ['AMD', 'AVGO', 'CRWD', 'MSFT', 'NVDA', 'ZZZ'] })]));
    await open('live-reuters-chip-maker-beats');
    expect(screen.getByRole('link', { name: 'Show all 6' }).getAttribute('href')).toBe('/intelligence/live-reuters-chip-maker-beats?names=all');
    cleanup();
    await open('live-reuters-chip-maker-beats', 'all');
    expect(screen.getByRole('link', { name: /ZZZ/ })).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Show all/ })).toBeNull();
  });

  it('says so when the story has left the read, rather than showing nothing', async () => {
    const { container } = await open('live-reuters-an-old-story');
    expect(screen.getByText('This story is not in the latest read.')).toBeTruthy();
    expect(container.textContent).toContain('Not in the latest read');
  });

  it('opens a stored story the feed has moved past, with its own day', async () => {
    mocks.stored.mockResolvedValue({ status: 'read', story: story({ id: 'live-reuters-an-old-story', headline: 'An old story', publishedAt: '2026-12-03T22:30:00Z' }) });
    const { container } = await open('live-reuters-an-old-story');
    expect(screen.getByRole('heading', { level: 2, name: 'An old story' })).toBeTruthy();
    expect(container.textContent).toContain('Reuters · Fri 4 Dec, 9:30am');
    expect(screen.getByRole('link', { name: 'Read at Reuters' })).toBeTruthy();
    expect(screen.queryByText('This story is not in the latest read.')).toBeNull();
  });

  it('a failed look for an older story offers another try, and never says it is gone', async () => {
    mocks.stored.mockResolvedValue({ status: 'unavailable' });
    const { container } = await open('live-reuters-an-old-story', undefined, 'NVDA');
    expect(container.textContent).toContain('Could not load');
    expect(fields(container.querySelector('form'))).toEqual([['name', 'NVDA']]);
    expect(screen.queryByText('This story is not in the latest read.')).toBeNull();
  });

  it('looks no further for a story the feed holds, or in the sample', async () => {
    await open('live-reuters-chip-maker-beats');
    mocks.news.mockResolvedValue({ ...live([story()]), source: 'sample' });
    await open('live-reuters-an-old-story');
    expect(mocks.stored).not.toHaveBeenCalled();
  });

  it('a failed read shows one red notice and a way to try again, nothing stale', async () => {
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = await open('live-reuters-chip-maker-beats');
    expect(screen.getByText('Data unavailable')).toBeTruthy();
    expect(container.querySelector('form')?.getAttribute('action')).toBe('/intelligence/live-reuters-chip-maker-beats');
    expect(screen.queryByText('Chip maker beats')).toBeNull();
  });
});

describe('/intelligence/<story> opened from one name\'s stories', () => {
  const six = ['NVDA', 'ZZZ', 'AMD', 'AVGO', 'TSM', 'MU'];

  it('goes back to that name, and Show all keeps it', async () => {
    mocks.news.mockResolvedValue(live([story({ tickers: six })]));
    await open('live-reuters-chip-maker-beats', undefined, 'nvda');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/intelligence?name=NVDA');
    expect(screen.getByRole('link', { name: 'Show all 6' }).getAttribute('href')).toBe('/intelligence/live-reuters-chip-maker-beats?name=NVDA&names=all');
  });

  it('Try again keeps the name and Show all, which a get form would otherwise drop', async () => {
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = await open('live-reuters-chip-maker-beats', 'all', 'NVDA');
    const form = container.querySelector('form');
    expect(form?.getAttribute('action')).toBe('/intelligence/live-reuters-chip-maker-beats');
    expect(fields(form)).toEqual([['name', 'NVDA'], ['names', 'all']]);
  });

  it('a name that is not a ticker is no name: the arrow goes to the whole feed', async () => {
    await open('live-reuters-chip-maker-beats', undefined, '<b>');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/intelligence');
  });
});

describe('/intelligence/<story> opened from the ticker page', () => {
  it('goes back to that name\'s page, and Show all keeps the way back', async () => {
    mocks.news.mockResolvedValue(live([story({ tickers: ['NVDA', 'ZZZ', 'AMD', 'AVGO', 'TSM', 'MU'] })]));
    await open('live-reuters-chip-maker-beats', undefined, 'NVDA', 'ticker');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/NVDA');
    expect(screen.getByRole('link', { name: 'Show all 6' }).getAttribute('href')).toBe('/intelligence/live-reuters-chip-maker-beats?name=NVDA&from=ticker&names=all');
  });

  it('keeps the way back when the story has left the read, and through Try again', async () => {
    await open('live-reuters-an-old-story', undefined, 'BHP.AX', 'ticker');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/BHP.AX');
    cleanup();
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = await open('live-reuters-chip-maker-beats', undefined, 'NVDA', 'ticker');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/tickers/NVDA');
    expect(fields(container.querySelector('form'))).toEqual([['name', 'NVDA'], ['from', 'ticker']]);
  });

  it('without a real name, or with any other word, the arrow stays in the feed', async () => {
    await open('live-reuters-chip-maker-beats', undefined, '<b>', 'ticker');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/intelligence');
    cleanup();
    await open('live-reuters-chip-maker-beats', undefined, 'NVDA', 'https://example.com');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/intelligence?name=NVDA');
  });
});

describe('/intelligence', () => {
  it('a failed read says Could not load under the name, with one red notice and Try again', async () => {
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = render(<>{await FeedPage({})}</>);
    expect(screen.getAllByRole('heading', { level: 1 }).map((h) => h.textContent)).toEqual(['News that matters']);
    expect(container.textContent).toContain('Could not load');
    expect(screen.getByText('Data unavailable')).toBeTruthy();
    expect(container.querySelector('form')?.getAttribute('action')).toBe('/intelligence');
    expect(fields(container.querySelector('form'))).toEqual([]);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('ends the failed frame on Try again, and shows no story, no count and no source', async () => {
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = render(<>{await FeedPage({})}</>);
    const text = container.textContent!.replace(/\s+/g, ' ');
    expect(text).toContain('Lyra could not read the latest headlines. Nothing is shown in its place.');
    expect(text.endsWith('Try again')).toBe(true);
    expect(text).not.toContain('in this read');
    expect(text).not.toContain('News: Finnhub');
  });

  it('Try again on one name\'s stories comes back to that name', async () => {
    mocks.news.mockResolvedValue({ feed: [], hypeMap: {}, source: 'unavailable', updatedAt: null });
    const { container } = render(<>{await FeedPage({ searchParams: Promise.resolve({ name: 'NVDA' }) })}</>);
    expect(container.querySelector('form')?.getAttribute('action')).toBe('/intelligence');
    expect(fields(container.querySelector('form'))).toEqual([['name', 'NVDA']]);
  });

  it('a live read lists the names talked about with their company', async () => {
    mocks.news.mockResolvedValue({ ...live([story()]), hypeMap: { ZZZ: { ticker: 'ZZZ', recentCount: 12, computedAt: '2026-12-11T22:00:00Z' } } });
    const { container } = render(<>{await FeedPage({})}</>);
    expect(container.textContent).toContain('On the names Lyra scans');
    expect(screen.getByRole('link', { name: /ZZZ.*Zed Systems/ }).getAttribute('href')).toBe('/intelligence?name=ZZZ');
    expect(screen.getByText('12 stories in 7 days')).toBeTruthy();
  });
});

describe('whose the prices are', () => {
  /** One real scan row in place of the examples. */
  const scanned = () => ({ mode: 'supabase', signals: [{ ...demoDashboardData.signals[0], symbol: 'ZZZ', close: 84.1, priceChange1d: 1.8, priceDay: '2026-12-10', priceFinal: true, sample: false, lastUpdated: '2026-12-10T21:05:00Z' }] });
  const talked = { hypeMap: { ZZZ: { ticker: 'ZZZ', recentCount: 12, computedAt: '2026-12-11T22:00:00Z' } } };

  it('credits them on the feed and on an opened story when the scan holds one', async () => {
    mocks.live.current = scanned();
    mocks.news.mockResolvedValue({ ...live([story()]), ...talked });
    const { container } = render(<>{await FeedPage({})}</>);
    expect(screen.getByText('US$84.10')).toBeTruthy();
    expect(container.textContent).toContain('News: Finnhub · Prices: Yahoo Finance · Most talked about counts news, not quality');
    cleanup();
    const opened = await open('live-reuters-chip-maker-beats');
    expect(opened.container.textContent).toContain('Read Sat 12 Dec, 9:22am · Prices: Yahoo Finance · Research');
  });

  it('puts no real price or move beside a sample headline, and gives its counts no days', async () => {
    mocks.live.current = scanned();
    mocks.news.mockResolvedValue({ ...live([story({ tickers: ['ZZZ'] })]), ...talked, source: 'sample', updatedAt: null });
    const { container } = render(<>{await FeedPage({})}</>);
    expect(screen.getByText('12 stories')).toBeTruthy();
    expect(screen.getByText('1 sample story')).toBeTruthy();
    expect(container.textContent).not.toMatch(/84\.10|1\.8%|7 days|in this read|Yahoo|counts once/);
    cleanup();
    const opened = await open('live-reuters-chip-maker-beats');
    expect(screen.getByText('Zed Systems')).toBeTruthy();
    expect(opened.container.textContent).not.toMatch(/84\.10|1\.8%|Yahoo/);
  });

  it('credits nobody for made-up prices', async () => {
    mocks.news.mockResolvedValue({ ...live([story()]), ...talked });
    const { container } = render(<>{await FeedPage({})}</>);
    expect(container.textContent).not.toContain('Yahoo');
  });
});

it('shows a retained correction in the timeline and withholds the superseded headline', async () => {
  const old = story({ headline: 'Chip maker ships 800 units', sourceUrl: 'https://www.reuters.com/articles/22' });
  const corrected = story({
    id: 'live-correction', headline: 'Correction: Chip maker ships 80 units',
    sourceUrl: old.sourceUrl + '/correction', publishedAt: '2026-12-10T22:30:00Z',
  });
  mocks.news.mockResolvedValue(live([old]));
  mocks.linked.mockResolvedValue([corrected]);
  await open(old.id);
  const timeline = screen.getByLabelText('Story timeline');
  expect(within(timeline).getByRole('link', { name: /Correction: Chip maker ships 80 units/ }).getAttribute('href')).toBe(corrected.sourceUrl);
  expect(screen.queryByText(old.headline)).toBeNull();
});
