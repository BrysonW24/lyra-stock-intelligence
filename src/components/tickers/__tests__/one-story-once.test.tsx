// @vitest-environment jsdom
/** In the news on a stock's page: a headline several outlets ran is one row, and a report left out is said. */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { TickerNews } from '@/components/tickers/TickerNews';
import { demoDashboardData } from '@/lib/demo-data';
import type { IntelligenceItem } from '@/lib/intelligence';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => '/tickers/NVDA' }));
afterEach(cleanup);

const signal = { ...demoDashboardData.signals[0]!, symbol: 'NVDA' };
const story = (outlet: string, headline: string, publishedAt: string, extra: Partial<IntelligenceItem> = {}): IntelligenceItem => ({
  id: `${outlet}-${publishedAt}`, tickers: ['NVDA'], sourceType: 'news', sourceName: outlet, sourceDomain: `${outlet.toLowerCase()}.example`,
  sourceUrl: `https://${outlet.toLowerCase()}.example/articles/11`, category: 'Guidance', headline, summary: 'One line.', publishedAt,
  sentiment: 'neutral', relevance: 'high', hypeImpact: 'steady', ...extra,
});
const card = (news: IntelligenceItem[]) => {
  render(<TickerNews signal={signal} news={news} newsSource="live" pageMode="supabase" />);
  return within(screen.getByRole('region', { name: 'In the news' }));
};
const SAME = 'Nvidia lifts its data centre outlook for next year';

it('shows a headline three outlets ran once, with the others a tap down, so three different stories fit', () => {
  const shown = card([
    story('North', SAME, '2026-12-23T19:00:00Z'),
    // One outlet's copy is on another company too: it is still the same headline.
    story('South', SAME, '2026-12-23T18:00:00Z', { tickers: ['NVDA', 'AMD'] }),
    story('East', SAME, '2026-12-23T17:00:00Z'),
    story('West', 'Nvidia opens a research office in Sydney this week', '2026-12-22T17:00:00Z'),
    story('Coast', 'Nvidia names a new head of its robotics business', '2026-12-21T17:00:00Z'),
  ]);
  expect(shown.getAllByText(SAME)).toHaveLength(1);
  expect(shown.getByText(/research office/)).toBeTruthy();
  expect(shown.getByText(/robotics business/)).toBeTruthy();
  const others = shown.getByText('Same headline elsewhere').closest('details')!;
  expect(others.open).toBe(false);
  expect([...others.querySelectorAll('a')].map((link) => link.getAttribute('href'))).toEqual(['https://south.example/articles/11', 'https://east.example/articles/11']);
  // The list under it is on the same clock as the row, and says which.
  expect([...others.querySelectorAll('a')].map((link) => link.textContent)).toEqual(['South · Wed, 23 Dec, 1:00 pm New York time', 'East · Wed, 23 Dec, 12:00 pm New York time']);
});

it('says when a correction and what it corrects carry one time, shows neither, and links the publisher', () => {
  const shown = card([
    story('North', 'Nvidia ships 80 units today', '2026-12-23T19:00:00Z', { id: 'a' }),
    story('North', 'Correction: Nvidia ships 8 units today', '2026-12-23T19:00:00Z', { id: 'b' }),
  ]);
  expect(shown.queryByText(/ships 80? units/)).toBeNull();
  expect(shown.getByText(/^A report is left out here:/)).toBeTruthy();
  expect(shown.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual(['https://north.example/articles/11']);
  expect(shown.getAllByRole('link')[0]!.textContent).toBe('North · Wed, 23 Dec, 2:00 pm New York time');
});

it('shows a later correction, and says nothing is left out', () => {
  const shown = card([
    story('North', 'Nvidia ships 80 units today', '2026-12-23T19:00:00Z', { id: 'a' }),
    story('North', 'Correction: Nvidia ships 8 units today', '2026-12-23T19:10:00Z', { id: 'b' }),
  ]);
  expect(shown.getByText('Correction: Nvidia ships 8 units today')).toBeTruthy();
  expect(shown.queryByText('Nvidia ships 80 units today')).toBeNull();
  expect(shown.queryByText(/left out here/)).toBeNull();
});
