// @vitest-environment jsdom
/** Saved names its close by the exchange's session day (the ticker page's day), not the day the price was read: under the list when the names share it, on the row when they do not. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: ReactNode }) => <a href={href}>{children}</a> }));

import { ResearchQueueView, type CurrentSnapshot } from '@/components/research/ResearchQueueView';
import { SaveButton } from '@/components/research/SaveButton';
import { loadQueue, toggleSave } from '@/lib/research-queue';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

// The screen checks a close against the clock, so the clock is held at the morning this price was read: Thu 17 Dec, 9:30am Sydney.
const READ_AT = new Date('2026-12-16T22:30:00Z');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: READ_AT });
  installMemoryStorage();
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ actions: { AAA: { splits: [] } } })));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

// Read on the morning of Thu 17 Dec (Sydney), from the finished session of Wed 16 Dec in New York.
const read: Record<string, CurrentSnapshot> = {
  AAA: { score: 72, scoreDelta: 1, close: 110, closeAt: '2026-12-16T21:30:00Z', priceDay: '2026-12-16', priceFinal: true, scoreDay: '2026-12-16', companyName: 'Triple A', status: 'watch' },
};

describe('/saved close day', () => {
  const keep = (symbol: string) => toggleSave({ symbol, kind: 'ticker', savedScore: 60, savedPrice: 100, savedAt: new Date().toISOString() });

  it.each([0, Infinity])('withholds an unusable current price of %s without losing the saved figures', async (close) => {
    keep('AAA');
    const current = { AAA: { ...read.AAA!, score: null, close } };
    const { container } = render(<ResearchQueueView current={current} watchlist={[]} mode="solo" />);
    fireEvent.click(await screen.findByText('Triple A'));
    expect(screen.getAllByText('Current figures unavailable')).toHaveLength(1);
    expect(screen.queryByText('Unavailable')).toBeNull();
    expect(container.textContent).toContain('score 60');
    expect(container.textContent).not.toMatch(/Infinity|∞|Latest/);
  });

  it('keeps a true zero score when the price is missing', async () => {
    keep('AAA');
    const current = { AAA: { ...read.AAA!, score: 0, close: 0 } };
    render(<ResearchQueueView current={current} watchlist={[]} mode="solo" />);
    fireEvent.click(await screen.findByText('Triple A'));
    expect(screen.getByText('score 0 (Wed 16 Dec close)')).toBeTruthy();
    expect(screen.getByText('Recorded score')).toBeTruthy();
  });

  it('says Wed 16 Dec under the list and Now on the row, never the 17th the price was read', async () => {
    keep('AAA');
    const { container } = render(<ResearchQueueView current={read} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain('Prices: Yahoo Finance, Wed 16 Dec close. Scores: Lyra, Wednesday\'s close.'));
    fireEvent.click(screen.getByText('Triple A'));
    expect(screen.getByText('Now')).toBeTruthy();
    // The price's own line and the line under the list give that day, so the score does not say it again.
    expect(container.textContent).toContain('score 72 · US$110');
    expect(container.textContent).not.toMatch(/17 Dec/);
  });

  it('says Wed 16 Dec on the row when another name is not at a finished close', async () => {
    keep('AAA');
    keep('BBB');
    // BBB's session is still open, so the two names share no close for the line under the list. Its score counts to the day before.
    const two = { AAA: { ...read.AAA!, scoreDay: '2026-12-16' }, BBB: { ...read.AAA!, companyName: 'Triple B', priceFinal: false, scoreDay: '2026-12-15' } };
    const { container } = render(<ResearchQueueView current={two} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain('Prices: Yahoo Finance, session open. Scores: Lyra, closes from Tuesday to Wednesday.'));
    expect(screen.getByText('Now, Wed 16 Dec')).toBeTruthy();
    // The open session's price says its own time, never Now.
    expect(screen.getByText('16:30 New York')).toBeTruthy();
    expect(screen.queryByText('Now')).toBeNull();
    expect(container.textContent).not.toMatch(/17 Dec/);
  });

  it('while the session is open, gives the scores the close before it, as the opened row does', async () => {
    keep('AAA');
    const open = { ...read.AAA!, priceFinal: false, scoreDay: '2026-12-15' };
    const { container } = render(<ResearchQueueView current={{ AAA: open }} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain("Saved on this device. Prices: Yahoo Finance, session open. Scores: Lyra, Tuesday's close. How it works"));
    expect(container.textContent).toContain('score 72 (Tue 15 Dec close)');
  });

  it('names no day for the scores when one came without it, and no scores where no name has one', async () => {
    keep('AAA');
    const open = { ...read.AAA!, priceFinal: false, scoreDay: undefined };
    const { container, rerender } = render(<ResearchQueueView current={{ AAA: open }} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain('Prices: Yahoo Finance, session open. Scores: Lyra, not every close was recorded.'));
    rerender(<ResearchQueueView current={{ AAA: { ...open, score: null } }} watchlist={[]} mode="solo" />);
    expect(container.textContent).toContain('Saved on this device. Prices: Yahoo Finance, session open. How it works');
    // A name the scan does not hold has neither, so nothing is claimed for it.
    rerender(<ResearchQueueView current={{}} watchlist={[]} mode="solo" />);
    expect(container.textContent).toContain('Saved on this device. How it works');
  });

  it('never calls a price Now when the name\'s scan has stopped: it gives the old close its day', async () => {
    keep('AAA');
    keep('BBB');
    // BBB was last scanned on Fri 4 Dec; AAA is at Wednesday's close. They share no close.
    const two = {
      AAA: { ...read.AAA!, scoreDay: '2026-12-16' },
      BBB: { ...read.AAA!, companyName: 'Triple B', closeAt: '2026-12-04T21:00:00Z', priceDay: '2026-12-04', scoreDay: '2026-12-04' },
    };
    const { container } = render(<ResearchQueueView current={two} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain('Prices: Yahoo Finance, closes from Fri 4 Dec to Wednesday. Scores: Lyra, closes from Fri 4 Dec to Wednesday.'));
    expect(screen.getByText('Now, Wed 16 Dec')).toBeTruthy();
    expect(screen.getByText('Fri 4 Dec close')).toBeTruthy();
    expect(screen.queryByText('Now')).toBeNull();
  });

  it('says under the list when a price came with no day, so none is taken for the last close', async () => {
    keep('AAA');
    keep('BBB');
    // BBB has a price whose move and day were not read: its row alone cannot say how old it is.
    const two = {
      AAA: { ...read.AAA!, priceFinal: false },
      BBB: { ...read.AAA!, companyName: 'Triple B', closeAt: undefined, priceDay: null, priceFinal: undefined, dayChangePct: null },
    };
    const { container } = render(<ResearchQueueView current={two} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain('Prices: Yahoo Finance, the day was not read for every price.'));
  });

  it('a list of one stale name does not say Now either', async () => {
    keep('AAA');
    const old = { AAA: { ...read.AAA!, closeAt: '2026-12-04T21:00:00Z', priceDay: '2026-12-04', scoreDay: '2026-12-04' } };
    const { container } = render(<ResearchQueueView current={old} watchlist={[]} mode="solo" />);
    await waitFor(() => expect(container.textContent).toContain("Prices: Yahoo Finance, Fri 4 Dec's close. Scores: Lyra, Fri 4 Dec's close."));
    expect(screen.getByText('Fri 4 Dec close')).toBeTruthy();
    expect(screen.queryByText(/^Now/)).toBeNull();
  });
});

describe('the day a saved price was from', () => {
  const show = (item: Partial<Parameters<typeof toggleSave>[0]>, current: Record<string, CurrentSnapshot> = read, mode: 'solo' | 'supabase' = 'solo') => {
    // Tapped on Sunday 13 December in Sydney.
    toggleSave({ symbol: 'AAA', kind: 'ticker', savedScore: 60, savedPrice: 100, savedAt: '2026-12-13T01:00:00Z', ...item });
    return render(<ResearchQueueView current={current} watchlist={[]} mode={mode} />).container.textContent;
  };

  it("names the price's own session, not the day of the tap", () => {
    const text = show({ savedPriceDay: '2026-12-11', savedPriceFinal: true, savedScoreDay: '2026-12-11' });
    expect(text).toContain('When saved, Fri 11 Dec close');
    // The score is from that same close, so the day is said once.
    expect(text).toContain('score 60 · US$100');
  });

  it('gives no day to a save from before the day was kept, and the score its own when only that was', () => {
    expect(show({})).toMatch(/When saved(?!,)/);
    cleanup();
    window.localStorage.clear();
    expect(show({ savedScoreDay: '2026-12-11' })).toContain('score 60 (Fri 11 Dec close) · US$100');
  });

  // The score change is the count of names scoring higher (saved-v3.html): no count is the same as no change known.
  it('on an account, gives no score change when only one of the two scores is on daily prices', () => {
    const day = '2026-12-15';
    const daily = { AAA: { ...read.AAA!, scoreDay: day } };
    expect(show({ savedScoreDay: '2026-12-11' }, daily, 'supabase')).toContain('1 scoring higher');
    for (const [item, now] of [[{ savedScoreDay: '2026-12-11' }, { AAA: { ...read.AAA!, scoreDay: undefined } }], [{}, daily]] as const) {
      cleanup();
      window.localStorage.clear();
      const text = show(item, now, 'supabase');
      expect(text).toContain('1 saved');
      expect(text).not.toContain('scoring higher');
    }
  });

  it('on Solo, where every score is daily, keeps the change of a save from before the day was kept', () => {
    const text = show({}, { AAA: { ...read.AAA!, scoreDay: '2026-12-15' } }, 'solo');
    expect(text).toContain('1 scoring higher');
  });

  it('says which close the score counts to beside a price from an open session', () => {
    expect(show({ savedPriceDay: '2026-12-11', savedPriceFinal: false, savedScoreDay: '2026-12-10' })).toContain('When saved, Fri 11 Dec sessionscore 60 (Thu 10 Dec close) · US$100');
    cleanup();
    window.localStorage.clear();
    expect(show({}, { AAA: { ...read.AAA!, priceFinal: false, scoreDay: '2026-12-15' } })).toContain('score 72 (Tue 15 Dec close)');
  });
});

it("keeps the day of the price and the score with a save, and none when they are not known", () => {
  render(<SaveButton symbol="AMD" price={100} score={60} priceDay="2026-12-11" priceFinal scoreDay="2026-12-11" />);
  fireEvent.click(screen.getByRole('button'));
  expect(loadQueue()[0]).toMatchObject({ symbol: 'AMD', savedPriceDay: '2026-12-11', savedPriceFinal: true, savedScoreDay: '2026-12-11' });
  cleanup();
  render(<SaveButton symbol="MSFT" price={100} score={60} />);
  fireEvent.click(screen.getByRole('button'));
  expect(loadQueue()[0]).not.toHaveProperty('savedPriceDay');
});
