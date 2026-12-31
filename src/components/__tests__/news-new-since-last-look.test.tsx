// @vitest-environment jsdom
/** Latest news and News that matters mark the stories Lyra has read since the reader last opened the page. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { IntelligenceFeed } from '@/components/intelligence/IntelligenceFeed';
import { LiveWire } from '@/components/LiveWire';
import { forgetOwner } from '@/lib/device-owner';
import { buildLiveWire } from '@/lib/feed';
import { demoIntelligenceFeed, type IntelligenceItem } from '@/lib/intelligence';
import { keptLooks, lookAgain, NEWS_SEEN } from '@/lib/news/last-look';

const DAY = '2026-12-24';
const at = (clock: string) => `${DAY}T${clock}:00.000Z`;
/** `read` is when Lyra read it. Every story here was published at 1am, before any of the visits. */
const story = (path: string, headline: string, read: string): IntelligenceItem => ({
  ...demoIntelligenceFeed[0]!, id: path, headline, tickers: ['MADE'], publishedAt: at('01:00'), sourceReadAt: at(read), sourceName: 'North', sourceUrl: `https://north.example/articles/${path}`,
});
const OLD = story('11', 'A made-up bakery opens in Hobart', '02:00');
const LATE = story('12', 'A made-up port adds a second crane', '05:00');

type Read = { stories: IntelligenceItem[]; read: string | null; sample?: boolean };
const PAGES = {
  'Latest news': ({ stories, read, sample = false }: Read) =>
    render(<LiveWire items={buildLiveWire([], stories, [], sample, false, false, sample, DAY)} unread={read || sample ? [] : ['news']} newsReadAt={read} zone="UTC" todayIso={DAY} />),
  'News that matters': ({ stories, read, sample = false }: Read) =>
    render(<IntelligenceFeed source={sample ? 'sample' : 'live'} zone="UTC" feed={stories} updatedAt={read} hypeMap={{}} />),
};
/** Opens the page afresh at a time of day, and says which stories carry the mark. */
function open(page: keyof typeof PAGES, clock: string, read: Read): string[] {
  cleanup();
  vi.setSystemTime(new Date(at(clock)));
  PAGES[page](read);
  return screen.queryAllByText('New').map((tag) => tag.closest('a')?.textContent?.match(/A made-up (\w+)/)?.[1] ?? '?');
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  window.localStorage.clear();
  forgetOwner();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe.each(Object.keys(PAGES) as Array<keyof typeof PAGES>)('%s', (page) => {
  it('marks nothing on a first visit', () => {
    expect(open(page, '03:00', { stories: [OLD], read: at('02:00') })).toEqual([]);
    expect(screen.queryByText(/since you last looked/)).toBeNull();
  });

  it('marks a story read since the last visit, even one published before it, and counts it', () => {
    open(page, '03:00', { stories: [OLD], read: at('02:00') });
    expect(open(page, '06:00', { stories: [OLD, LATE], read: at('05:00') })).toEqual(['port']);
    expect(screen.getByText('1 new story since you last looked')).toBeTruthy();
  });

  it('keeps the marks through a reload, and drops them on the next visit', () => {
    open(page, '03:00', { stories: [OLD], read: at('02:00') });
    open(page, '06:00', { stories: [OLD, LATE], read: at('05:00') });
    expect(open(page, '06:10', { stories: [OLD, LATE], read: at('05:00') })).toEqual(['port']);
    expect(open(page, '08:00', { stories: [OLD, LATE], read: at('05:00') })).toEqual([]);
  });

  it('does not move the last visit on when the news could not be read', () => {
    open(page, '03:00', { stories: [OLD], read: at('02:00') });
    const before = window.localStorage.getItem(NEWS_SEEN);
    expect(before).not.toBeNull();
    expect(open(page, '06:00', { stories: [], read: null })).toEqual([]);
    expect(window.localStorage.getItem(NEWS_SEEN)).toBe(before);
    expect(open(page, '07:00', { stories: [OLD, LATE], read: at('05:00') })).toEqual(['port']);
  });

  it('marks no example and keeps nothing for one', () => {
    open(page, '03:00', { stories: [OLD], read: null, sample: true });
    expect(open(page, '06:00', { stories: [OLD, LATE], read: null, sample: true })).toEqual([]);
    expect(window.localStorage.getItem(NEWS_SEEN)).toBeNull();
  });
});

describe('what is kept', () => {
  it('is apart for each page: opening one does not use up the marks of the other', () => {
    open('Latest news', '03:00', { stories: [OLD], read: at('02:00') });
    open('News that matters', '03:01', { stories: [OLD], read: at('02:00') });
    open('Latest news', '06:00', { stories: [OLD, LATE], read: at('05:00') });
    expect(open('News that matters', '08:00', { stories: [OLD, LATE], read: at('05:00') })).toEqual(['port']);
  });

  it('is times only, and never goes back to an older read', () => {
    open('Latest news', '03:00', { stories: [OLD], read: at('02:00') });
    expect(JSON.parse(window.localStorage.getItem(NEWS_SEEN)!)).toEqual({ wire: { from: null, read: Date.parse(at('02:00')), at: Date.parse(at('03:00')) } });
    expect(lookAgain({ from: null, read: 500, at: 0 }, 200, 10_000_000)).toEqual({ from: 500, read: 500, at: 10_000_000 });
  });

  it.each(['not json', 'null', '7', '{"wire":{"from":"x","read":1,"at":1}}', '{"wire":{"from":null,"read":null,"at":1}}'])('is a first visit when it is damaged: %s', (raw) => {
    expect(keptLooks(raw)).toEqual({});
  });
});
