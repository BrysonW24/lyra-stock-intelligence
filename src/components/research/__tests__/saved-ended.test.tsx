// @vitest-environment jsdom
/**
 * A saved company whose ticker stopped standing for it (contracts/ended-listings.json): Saved says what happened, shows
 * no figure that is another company's, and keeps what the reader saved.
 */
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));
vi.mock('@/components/TickerLogo', () => ({ TickerLogo: () => null }));

import { ResearchQueueView, type CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { endedListing } from '@/lib/ended-listings';
import { loadQueue, toggleSave } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

const renamed = endedListing('PSTG')!;
const bought = endedListing('ANSS')!;
let asked: string[];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-30T02:00:00Z'), toFake: ['Date'] });
  installMemoryStorage();
  asked = [];
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    asked.push(`${url} ${String(init?.body ?? '')}`);
    return new Response(JSON.stringify({ actions: {}, closes: {} }));
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const figures: CurrentSnapshot = {
  score: 72, scoreDelta: 1, close: 110, dayChangePct: 1.8, closeAt: '2026-12-29T21:00:00Z', priceDay: '2026-12-29', priceFinal: true,
  companyName: 'Another Fund', status: 'watch',
};
const keep = (symbol: string, savedAt: string) =>
  toggleSave({ symbol, kind: 'ticker', label: symbol, savedScore: 60, savedPrice: 50, savedAt, note: 'Why I saved it' });
const show = (current: Record<string, CurrentSnapshot> = {}, unavailable = false, watchlist: string[] = []) =>
  render(<ResearchQueueView current={current} watchlist={watchlist} mode="supabase" unavailable={unavailable} />);
const row = (symbol: string) => screen.getByRole('link', { name: symbol }).closest('li') as HTMLElement;

it('says the ticker changed, opens the new one, and keeps the note', () => {
  keep('PSTG', '2026-03-02T16:00:00Z');
  show();
  const words = row('PSTG').textContent ?? '';
  expect(words).toContain(renamed.short);
  expect(words).toContain(renamed.sentence);
  expect(words).toContain('Why I saved it');
  expect(words).not.toContain('Current figures unavailable');
  expect(within(row('PSTG')).getByText('Open P').closest('a')?.getAttribute('href')).toBe('/tickers/P');
  // Nothing to watch under letters that no longer price it.
  expect(within(row('PSTG')).queryByText('Add to Watchlist')).toBeNull();
  expect(loadQueue()).toMatchObject([{ symbol: 'PSTG', savedPrice: 50, note: 'Why I saved it' }]);
});

it('still says a company that has gone is on the watchlist', () => {
  keep('PSTG', '2026-03-02T16:00:00Z');
  show({}, false, ['PSTG']);
  expect(within(row('PSTG')).getByText('On Watchlist').closest('a')?.getAttribute('href')).toBe('/watchlist');
  expect(within(row('PSTG')).queryByText('Add to Watchlist')).toBeNull();
});

it('shows no figure from the letters\' new owner beside a company saved before it was bought, and asks for none', () => {
  keep('ANSS', '2025-07-01T16:00:00Z');
  show({ ANSS: figures });
  const words = row('ANSS').textContent ?? '';
  expect(words).toContain(bought.sentence);
  expect(words).toContain(bought.note!);
  expect(words).not.toContain('110.00');
  expect(words).not.toContain('Another Fund');
  expect(within(row('ANSS')).queryByText(/^Open (?!ANSS)/)).toBeNull();
  expect(asked.filter((ask) => ask.includes('ANSS'))).toEqual([]);
});

it('keeps the figures of a name saved after the letters changed hands, when the scan reads them', () => {
  keep('ANSS', '2026-12-01T16:00:00Z');
  show({ ANSS: figures });
  const words = row('ANSS').textContent ?? '';
  expect(words).toContain('110.00');
  expect(words).not.toContain(bought.sentence);
});

it('still says it when the prices could not be read', () => {
  keep('PSTG', '2026-03-02T16:00:00Z');
  show({}, true);
  expect(row('PSTG').textContent).toContain(renamed.sentence);
});

it('leaves any other name with no figures as it was', () => {
  keep('KESTR', '2026-12-01T16:00:00Z');
  show();
  expect(row('KESTR').textContent).toContain('Current figures unavailable');
});
