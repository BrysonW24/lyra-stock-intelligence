// @vitest-environment jsdom
/**
 * "Since saved" must be worked out from the saved snapshot, and say no figure when there is nothing to compare.
 * As saved-v3.html draws it: the row's tag says the price change with the day of the save, and the score change is
 * the count of names scoring higher.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchQueueView, type CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { loadQueue, toggleSave } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('next/link', () => ({
  default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a>,
}));

beforeEach(() => {
  installMemoryStorage();
  // No split on record for any name: the price move is shown once that history has been read.
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ actions: { AAA: { splits: [] }, ZZZ: { splits: [] } } })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const now: Record<string, CurrentSnapshot> = {
  AAA: { score: 72, scoreDelta: 1, close: 110, companyName: 'Triple A', status: 'watch' },
};
const save = (symbol: string) =>
  toggleSave({ symbol, kind: 'ticker', savedScore: 60, savedPrice: 100, savedAt: new Date().toISOString() });
/** The row's tags, as a sighted reader has them: each tag's words, without the longer ones a screen reader is given. */
const tags = () => [...document.querySelectorAll('[data-reasons] > span')].map((tag) => (tag.querySelector('[aria-hidden]') ?? tag).textContent);
// The day is the save's own, in short words: "27 Dec", and "Sept" in September.
const SINCE = /^\+10\.0% since saved, \d{1,2} [A-Z][a-z]{2,3}$/;
const SAVED = /^Saved \d{1,2} [A-Z][a-z]{2,3}$/;

describe('ResearchQueueView', () => {
  it('says the queue is empty before anything is saved', () => {
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    expect(screen.getByText('Nothing saved yet.')).toBeTruthy();
  });

  it('shows the score and price move since the name was saved', async () => {
    save('AAA');
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(tags()[0]).toMatch(SINCE));
    expect(tags()).toHaveLength(1);
    // The score went from 60 to 72: it is the one name scoring higher.
    expect(screen.getByText('1 scoring higher')).toBeTruthy();
  });

  it('shows no price words while the split history is still being read', () => {
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
    save('AAA');
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    expect(tags()).toHaveLength(1);
    expect(tags()[0]).toMatch(SAVED);
    expect(screen.getByText('1 scoring higher')).toBeTruthy();
  });

  it.each([
    ['the split list is missing', async () => new Response(JSON.stringify({ actions: { AAA: {} } }))],
    ['the request fails', async () => Promise.reject(new Error('offline'))],
    ['the server answers with an error', async () => new Response('nope', { status: 500 })],
    ['this name has no history in the answer', async () => new Response(JSON.stringify({ actions: { AAA: null } }))],
  ])('says the price change is not checked when %s', async (_case, answer) => {
    vi.stubGlobal('fetch', answer);
    save('AAA');
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(tags()).toContain('Price change not checked'));
    // Said in words, with no figure that might be a split.
    expect(tags()).toHaveLength(2);
    expect(tags()[0]).toMatch(SAVED);
    expect(document.querySelector('[data-reasons]')?.textContent).not.toMatch(/%/);
    // A screen reader is told why.
    expect(document.querySelector('[data-reasons] .sr-only')?.textContent).toMatch(/share-split history/);
  });

  it('says n/a for a saved name that is not in the current scan', () => {
    save('ZZZ');
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    expect(tags()).toHaveLength(1);
    expect(tags()[0]).toMatch(SAVED);
    // No score now to set against the saved one, so no count of names scoring higher.
    expect(screen.queryByText(/scoring higher/)).toBeNull();
    expect(screen.getByText('1 saved')).toBeTruthy();
  });

  it('dates the priced close separately from the zero score on a row without a price', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-22T23:00:00Z'));
      save('AAA');
      save('ZZZ');
      const current: Record<string, CurrentSnapshot> = {
        AAA: { ...now.AAA, score: null, closeAt: '2026-12-22T21:05:00Z', priceDay: '2026-12-22', priceFinal: true },
        ZZZ: { ...now.AAA, score: 0, close: 0, closeAt: '2026-12-21T21:05:00Z', priceDay: '2026-12-21', priceFinal: true, scoreDay: '2026-12-21' },
      };
      render(<ResearchQueueView current={current} watchlist={[]} mode="solo" />);
      expect(screen.getByText(/Prices: Yahoo Finance, Tue 22 Dec close\./)).toBeTruthy();
      expect(screen.getByText(/Scores: Lyra, .*Monday's close/)).toBeTruthy();
      expect(screen.queryByText(/Scores at the last close/)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps a note and removes a name on request', () => {
    save('AAA');
    render(<ResearchQueueView current={now} watchlist={[]} mode="solo" />);
    expect(screen.queryByRole('button', { name: 'Remove AAA' })).toBeNull();
    expect(screen.getByText('1 scoring higher')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.getByText('score 60 · US$100.00')).toBeTruthy();
    expect(screen.getByText('score 72 · US$110.00')).toBeTruthy();
    fireEvent.blur(screen.getByPlaceholderText('Add a note...'), { target: { value: 'wait for earnings' } });
    expect(loadQueue()[0].note).toBe('wait for earnings');

    // There are words to lose, so it asks first.
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAA' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove AAA and its note' }));
    expect(loadQueue()).toEqual([]);
    expect(screen.getByText('Nothing saved yet.')).toBeTruthy();
  });
});


describe('opened Saved figures with unusable current data', () => {
  it('does not call a dated zero price and missing score Now', () => {
    save('AAA');
    render(<ResearchQueueView current={{ AAA: { score: null, scoreDelta: null, close: 0, closeAt: '2026-12-21T21:00:00Z', companyName: 'Triple A', status: 'watch' } }} watchlist={[]} mode="solo" />);
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.queryByText('Unavailable')).toBeNull();
    expect(screen.getByText('Current figures unavailable')).toBeTruthy();
  });
  it('keeps saved figures when the current snapshot is missing', () => {
    save('AAA');
    render(<ResearchQueueView current={{}} watchlist={[]} mode="solo" />);
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.getByText('score 60 · US$100.00')).toBeTruthy();
    expect(screen.getByText('Current figures unavailable')).toBeTruthy();
  });

  it('dates a zero score by its own close when no price can be shown', () => {
    save('AAA');
    render(<ResearchQueueView current={{ AAA: { ...now.AAA, score: 0, close: 0, closeAt: '2026-12-22T21:05:00Z', priceDay: '2026-12-22', priceFinal: true, scoreDay: '2026-12-21' } }} watchlist={[]} mode="solo" />);
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.getByText('Recorded score')).toBeTruthy();
    expect(screen.getByText(/^score 0 .*21 Dec.*close/)).toBeTruthy();
  });

  it('does not claim freshness for a price without a date', () => {
    save('AAA');
    render(<ResearchQueueView current={{ AAA: { ...now.AAA, score: null } }} watchlist={[]} mode="solo" />);
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.getByText('Price date unavailable')).toBeTruthy();
    expect(screen.getByText('US$110.00', { selector: 'b' })).toBeTruthy();
  });

  it('keeps a real zero score and a positive current price visible', () => {
    save('AAA');
    render(<ResearchQueueView current={{ AAA: { score: 0, scoreDelta: null, close: 188, closeAt: '2026-12-21T21:00:00Z', companyName: 'Triple A', status: 'watch' } }} watchlist={[]} mode="solo" />);
    fireEvent.click(screen.getByRole('button', { name: 'AAA details' }));
    expect(screen.getByText(/score 0 · US\$188\.00/)).toBeTruthy();
    expect(screen.queryByText('Current figures unavailable')).toBeNull();
  });
});
