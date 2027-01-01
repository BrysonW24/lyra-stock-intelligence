// @vitest-environment jsdom
/** Which days of news were cut at the limit, on the full story (home-news-cut-short-v3.html, frame 3). */
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { MarketStoryCard } from '@/components/market-story/MarketStoryCard';
import { NewsReadCard } from '@/components/market-story/NewsCut';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const cut = (at: string) => ({ kind: 'cut' as const, at, limit: 200 });
const rows = (container: HTMLElement) => [...container.querySelectorAll('[data-cut-day]')].map((row) => row.textContent);

it('names the one day, its limit and what can be missing', () => {
  const { container } = render(<NewsReadCard days={[cut('2026-12-30T12:00:00Z')]} timeZone="America/New_York" />);
  const card = within(screen.getByRole('region', { name: 'How much news was read' }));
  expect(rows(container)).toEqual(['Wed 30 DecLatest 200 headlinesCut short']);
  expect(card.getByText(/An earlier story on Wed 30 Dec can be missing\./)).toBeTruthy();
  expect(card.getByText(/Lyra also looked for earlier reports on companies it follows closely\./)).toBeTruthy();
});

it("lists each of the reader's days once", () => {
  // Just after midnight UTC on the 31st is still the 30th in New York.
  const days = [cut('2026-12-29T12:00:00Z'), cut('2026-12-30T12:00:00Z'), cut('2026-12-31T00:10:00Z')];
  const { container } = render(<NewsReadCard days={days} timeZone="America/New_York" />);
  expect(rows(container)).toEqual(['Tue 29 DecLatest 200 headlinesCut short', 'Wed 30 DecLatest 200 headlinesCut short']);
  expect(screen.getByText(/An earlier story on these days can be missing\./)).toBeTruthy();
});

it('is on the full story only when a day was cut, and a day not read keeps its own line', async () => {
  const payload = {
    now: '2026-12-30T23:30:00Z', mode: 'supabase', snapshot: null, signals: [], held: [], watched: [], catalysts: [], headlines: [],
    official: [], crossovers: [], previousCloseAt: '2026-12-29T21:00:00.000Z',
  };
  const open = async (newsNotes: unknown[]) => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ...payload, newsNotes })));
    const { container } = render(<MarketStoryCard full />);
    await screen.findByRole('region', { name: 'What is next' });
    return container;
  };
  const unread = { kind: 'unread', at: '2026-12-29T12:00:00Z' };
  expect(rows(await open([cut('2026-12-30T12:00:00Z'), unread]))).toHaveLength(1);
  expect(screen.getByText(/^News could not be read for /)).toBeTruthy();
  cleanup();
  expect(rows(await open([unread]))).toHaveLength(0);
  expect(screen.queryByText('How much news was read')).toBeNull();
});
