// @vitest-environment jsdom
/** The counts say what each counts, a story row says where it is from, and its time is on the opened story. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams() }));

import { IntelligenceFeed } from '@/components/intelligence/IntelligenceFeed';
import { leftOutOfRead, mostTalked, readWords, timeOf } from '@/components/intelligence/story-words';
import type { IntelligenceItem } from '@/lib/intelligence';

afterEach(cleanup);
const item = (over: Partial<IntelligenceItem>): IntelligenceItem => ({
  id: 'a', tickers: ['NVDA'], sourceType: 'news', sourceName: 'Reuters', sourceDomain: 'reuters.com', category: 'Earnings' as never,
  headline: 'Chip maker beats', summary: 's', publishedAt: '2026-12-09T22:30:00Z', sentiment: 'positive', relevance: 'high', hypeImpact: 'steady', ...over,
}) as IntelligenceItem;

describe('/intelligence counts and rows', () => {
  it('says how many stories the read holds and what each name\'s count is', () => {
    const feed = [item({}), item({ id: 'b', headline: 'Another', tickers: [] })];
    const { container } = render(<IntelligenceFeed source="live" feed={feed} hypeMap={{ NVDA: { ticker: 'NVDA', recentCount: 531, computedAt: '2026-12-16T10:00:00Z' } }}
      names={{ NVDA: 'NVIDIA' }} />);
    expect(screen.getByText('2 stories in this read')).toBeTruthy();
    expect(screen.getByText('531 stories in 7 days')).toBeTruthy();
    expect(screen.getByText('NVIDIA')).toBeTruthy();
    expect(container.textContent).not.toMatch(/Relevant stories in the last news read|Stories loaded below|rising|cooling|hype/i);
  });

  it('one story is one story, in the read and on a name', () => {
    render(<IntelligenceFeed source="live" feed={[item({})]} hypeMap={{ NVDA: { ticker: 'NVDA', recentCount: 1 } }} />);
    expect(screen.getByText('1 story in this read')).toBeTruthy();
    expect(screen.getByText('1 story in 7 days')).toBeTruthy();
  });

  it('a story row says its source and how many names, opens its own page, and leaves its time to that page', () => {
    const { container } = render(<IntelligenceFeed source="live" zone="Australia/Sydney" feed={[item({ tickers: ['NVDA', 'AMD'] })]} hypeMap={{}} />);
    const row = screen.getByRole('link', { name: /Chip maker beats/ });
    expect(row.getAttribute('href')).toBe('/intelligence/a');
    expect(row.textContent).toContain('Reuters · 2 names');
    expect(container.textContent).not.toMatch(/\d+:\d+am · Reuters/);
    // The opened story's time, in the reader's zone: 22:30 UTC is 9:30 the next morning in Sydney (summer time).
    expect(timeOf('2026-12-09T22:30:00Z', 'Australia/Sydney')).toBe('9:30am');
    expect(timeOf('not a time', 'Australia/Sydney')).toBe('');
  });

  it('names the news source and when it was read, in the reader\'s zone, as the render\'s source line', () => {
    const { container } = render(<IntelligenceFeed source="live" zone="Australia/Sydney" feed={[item({})]} hypeMap={{}} updatedAt="2026-12-11T22:22:00Z" />);
    const later = new Date('2026-12-14T02:00:00Z');
    expect(readWords('2026-12-11T22:22:00Z', 'Australia/Sydney', later)).toBe('Sat 12 Dec, 9:22am');
    // Plain characters only: no narrow no-break space (U+202F) or no-break space before am/pm.
    expect(container.textContent).toContain('News: Finnhub, read Sat 12 Dec, 9:22am · Most talked about counts news, not quality · Research');
  });

  it('says "today" for a read on the reader\'s own day, whatever the day is in London', () => {
    // 11:30am on the 12th in Sydney is still the 12th in UTC, but the read was at 10:22pm UTC on the 11th.
    expect(readWords('2026-12-11T22:22:00Z', 'Australia/Sydney', new Date('2026-12-12T00:30:00Z'))).toBe('today, 9:22am');
    expect(readWords('2026-12-11T22:22:00Z', 'UTC', new Date('2026-12-12T00:30:00Z'))).toBe('Fri 11 Dec, 10:22pm');
    expect(readWords('not a time', 'UTC')).toBe('');
  });

  it('says when it was read once: on the card of names where that shows, and on the last line where it does not', () => {
    const { container } = render(<IntelligenceFeed source="live" zone="Australia/Sydney" feed={[item({})]} updatedAt="2026-12-11T22:22:00Z"
      hypeMap={{ NVDA: { ticker: 'NVDA', recentCount: 4 } }} book={{ mode: 'account', symbols: ['NVDA'] }} />);
    const times = () => container.textContent!.match(/read Sat 12 Dec, 9:22am/g);
    expect(screen.getByText('1 story in this read · read Sat 12 Dec, 9:22am')).toBeTruthy();
    expect(times()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Yours' }));
    expect(container.textContent).toContain('News: Finnhub, read Sat 12 Dec, 9:22am');
    expect(times()).toHaveLength(1);
  });
});

describe('names are ordered by story count, never a score', () => {
  it('lists the busiest name first, each a way to its stories', () => {
    const hypeMap = { AMD: { ticker: 'AMD', recentCount: 18 }, NVDA: { ticker: 'NVDA', recentCount: 531 }, TSM: { ticker: 'TSM', recentCount: 40 } };
    const { container } = render(<IntelligenceFeed source="live" feed={[item({})]} hypeMap={hypeMap} />);
    const order = Array.from(container.querySelectorAll('a[href^="/intelligence?name="]')).map((a) => a.getAttribute('href'));
    expect(order).toEqual(['/intelligence?name=NVDA', '/intelligence?name=TSM', '/intelligence?name=AMD']);
  });
});

describe('a company the newest read got no answer for', () => {
  const at = (ticker: string, recentCount: number, computedAt: string) => ({ [ticker]: { ticker, recentCount, computedAt } });
  const hypeMap = {
    ...at('NVDA', 40, '2026-12-30T23:41:07Z'), ...at('AMD', 12, '2026-12-30T23:41:09Z'),
    // The most stories of all, from the read before.
    ...at('TSM', 90, '2026-12-30T19:41:00Z'), ...at('GONE', 99, '2026-12-01T19:41:00Z'),
  };

  it('is not ranked by its older count beside the new ones', () => {
    expect(mostTalked(hypeMap).map(({ ticker }) => ticker)).toEqual(['NVDA', 'AMD']);
  });

  it('is counted as left out, and so is one never counted, but not one counted with no story', () => {
    const countedAt = {
      ...Object.fromEntries(Object.values(hypeMap).map(({ ticker, computedAt }) => [ticker, computedAt])),
      QUIET: '2026-12-30T23:41:08Z', GOOGL: '2026-12-30T23:41:08Z',
    };
    expect(leftOutOfRead(countedAt, ['NVDA', 'AMD', 'QUIET', 'TSM', 'GONE', 'NEVER'])).toBe(3);
    // Alphabet's two share classes are one company, counted under the first.
    expect(leftOutOfRead(countedAt, ['NVDA', 'QUIET', 'GOOGL', 'GOOG'])).toBe(0);
    expect(leftOutOfRead(undefined, ['NVDA'])).toBe(0);
  });

  it('is said on the card, and not when none was left out', () => {
    const { container, rerender } = render(<IntelligenceFeed source="live" feed={[item({})]} hypeMap={hypeMap} leftOut={1} />);
    expect(container.textContent).toContain('1 company has no count from the newest read, so it is left out.');
    rerender(<IntelligenceFeed source="live" feed={[item({})]} hypeMap={hypeMap} leftOut={3} />);
    expect(container.textContent).toContain('3 companies have no count from the newest read, so they are left out.');
    rerender(<IntelligenceFeed source="live" feed={[item({})]} hypeMap={hypeMap} />);
    expect(container.textContent).not.toContain('left out');
  });
});
