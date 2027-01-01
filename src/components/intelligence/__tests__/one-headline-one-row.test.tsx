// @vitest-environment jsdom
/** A headline several outlets ran is one row in News that matters, counted once, with the other outlets one tap down. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const search = vi.hoisted(() => ({ current: new URLSearchParams() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => search.current }));

import { IntelligenceFeed } from '@/components/intelligence/IntelligenceFeed';
import type { IntelligenceItem } from '@/lib/intelligence';

afterEach(() => {
  cleanup();
  search.current = new URLSearchParams();
});

const HEADLINE = 'Micron opens a second plant in Idaho';
const story = (id: string, outlet: string, over: Partial<IntelligenceItem> = {}): IntelligenceItem => ({
  id, tickers: ['MU'], sourceType: 'news', sourceName: outlet, sourceDomain: `${outlet.toLowerCase()}.example`, sourceUrl: `https://${outlet.toLowerCase()}.example/articles/${id}`,
  category: 'Earnings' as never, headline: HEADLINE, summary: 's', publishedAt: '2026-12-09T10:00:00Z', sentiment: 'neutral', relevance: 'high', hypeImpact: 'steady', ...over,
}) as IntelligenceItem;
const COPIES = [story('1', 'North'), story('2', 'South', { publishedAt: '2026-12-09T09:00:00Z' })];
const TALKED = { MU: { ticker: 'MU', recentCount: 1 } };
const rows = () => screen.queryAllByRole('link', { name: new RegExp(HEADLINE) }).map((row) => row.getAttribute('href'));

describe('one headline from several outlets', () => {
  it('is one row and one story, with the other outlet a tap below', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={COPIES} hypeMap={TALKED} />);
    expect(rows()).toEqual(['/intelligence/1']);
    expect(screen.getByText('1 story in this read')).toBeTruthy();
    expect(screen.getByText('Same headline elsewhere')).toBeTruthy();
    expect(screen.getByRole('link', { name: /^South · /, hidden: true }).getAttribute('href')).toBe('https://south.example/articles/2');
  });

  it('stays two rows when the copies are over six hours apart, or name different companies', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={[COPIES[0]!, story('2', 'South', { publishedAt: '2026-12-09T03:00:00Z' })]} hypeMap={TALKED} />);
    expect(rows()).toHaveLength(2);
    cleanup();
    render(<IntelligenceFeed source="live" zone="UTC" feed={[COPIES[0]!, story('2', 'South', { tickers: ['MU', 'AMD'] })]} hypeMap={TALKED} />);
    expect(rows()).toHaveLength(2);
    expect(screen.queryByText('Same headline elsewhere')).toBeNull();
  });

  it('is one row on one name\'s stories even where a copy names another company too', () => {
    search.current = new URLSearchParams('name=MU');
    render(<IntelligenceFeed source="live" zone="UTC" feed={[COPIES[0]!, story('2', 'South', { tickers: ['MU', 'AMD'], publishedAt: '2026-12-09T09:00:00Z' })]} hypeMap={TALKED} />);
    expect(rows()).toEqual(['/intelligence/1?name=MU']);
  });

  it('leaves the samples as they are', () => {
    render(<IntelligenceFeed source="sample" zone="UTC" feed={COPIES} hypeMap={TALKED} />);
    expect(rows()).toHaveLength(2);
  });
});

describe('what the list leaves out', () => {
  const wrong = story('9', 'North', { headline: 'Micron sells its plant for US$3 billion' });
  const correction = { ...wrong, id: '10', headline: 'CORRECTED: Micron sells its plant for US$2 billion' };

  it('names a report whose correction carries the same time, and gives the way to it', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={[wrong, correction]} hypeMap={TALKED} />);
    expect(screen.queryByText(/sells its plant/)).toBeNull();
    expect(screen.queryByText('No stories in this read.')).toBeNull();
    expect(screen.getByText(/^A report is left out here:/)).toBeTruthy();
    expect(screen.getByRole('link', { name: /^MU · North/ }).getAttribute('href')).toBe('https://north.example/articles/9');
  });

  it('is not said under Yours for a company the reader does not hold', () => {
    render(<IntelligenceFeed source="live" zone="UTC" feed={[wrong, correction, story('3', 'South', { tickers: ['AMD'], headline: 'AMD names a new finance chief' })]} hypeMap={TALKED} book={{ mode: 'account', symbols: ['AMD'] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
    expect(screen.getByText('AMD names a new finance chief')).toBeTruthy();
    expect(screen.queryByText(/left out here/)).toBeNull();
  });

  it('says it holds only the newest stories, when the read stopped at that many', () => {
    const { rerender } = render(<IntelligenceFeed source="live" zone="UTC" feed={COPIES} hypeMap={TALKED} newestOnly={240} />);
    expect(screen.getByText(/^News comes from the newest 240 stored stories/)).toBeTruthy();
    rerender(<IntelligenceFeed source="live" zone="UTC" feed={COPIES} hypeMap={TALKED} />);
    expect(screen.queryByText(/newest 240/)).toBeNull();
  });
});
