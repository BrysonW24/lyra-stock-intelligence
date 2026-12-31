// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

// The report replaces a Simple-mode link's address on a phone, so it reads the router.
vi.mock('next/navigation', () => ({ useRouter: () => ({ back: vi.fn(), replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }) }));

import { EconomyFigure, EconomyReport } from '@/components/economy/EconomyReport';
import { changeLine, companionWords, drawnObservation } from '@/components/economy/figure-words';
import type { EconomyIndicator } from '@/lib/economy/types';
import { JUNE_2026, indicator } from '@/lib/economy/__tests__/fixtures';
import { readEconomy } from '@/lib/economy/read';

afterEach(cleanup);

/** The change under an opened figure's number, as the page draws it. */
const moved = (i: EconomyIndicator) => changeLine(i, drawnObservation);
const live = (id: string, over: object) => indicator(id, { provenance: 'live', history: [], ...over });

describe('the line under an opened figure (explore-economy-v3.html frame 2)', () => {
  it('moves a level in points between the figures as shown, or says it did not move', () => {
    expect(moved(live('cashRate', { value: 4.6, previous: 4.36, period: '2026-10' }))).toEqual({ text: 'Up 0.24 pts', move: 1 });
    expect(moved(live('unemployment', { value: 4.75, previous: 4.62, period: '2026-10' }))).toEqual({ text: 'Up 0.2 pts', move: 1 });
    expect(moved(live('savingRatio', { value: 6.2, previous: 6.5, period: '2026-Q2' }))).toEqual({ text: 'Down 0.3 pts', move: -1 });
    // 4.718 and 4.652 both show as 4.7%, so the line does not claim a move the figure does not show.
    expect(moved(live('unemployment', { value: 4.718, previous: 4.652, period: '2026-10' }))).toEqual({ text: 'No change', move: 0 });
  });

  it('says "in a month" for the bond yield only when the reading before is a month back', () => {
    const history = [{ period: '2026-10', value: 5.265 }, { period: '2026-11', value: 4.993 }];
    expect(moved(live('bondYield10', { value: 4.993, previous: 5.265, period: '2026-11', history })))
      .toEqual({ text: 'Down 0.27 pts in a month', move: -1 });
    // 5.265 shows as 5.26%, so the move is the 0.27 between the two figures a reader sees.
    expect(moved(live('bondYield10', { value: 4.993, previous: 5.265, period: '2026-11' })).text).toBe('Down 0.27 pts');
  });

  it('moves a growth rate from one rate to another', () => {
    expect(moved(live('wages', { value: 3.4, previous: 3.2, period: '2026-Q2' }))).toEqual({ text: expect.stringMatching(/^Up from \+?3\.2%$/), move: 1 });
    expect(moved(live('wages', { value: 3.2, previous: 3.2, period: '2026-Q2' }))).toEqual({ text: 'No change', move: 0 });
  });

  it('compares the daily dollar with the reading a month before, and says nothing when the history does not reach it', () => {
    const chartHistory = [{ period: '2026-11-13', value: 0.65 }, { period: '2026-12-16', value: 0.659 }, { period: '2026-12-17', value: 0.66 }];
    // A month before 17 Dec is 17 Nov; the last reading by then is Friday 13 Nov.
    expect(moved(live('dollar', { unit: 'usd', value: 0.66, previous: 0.659, period: '2026-12-17', chartHistory })))
      .toEqual({ text: 'Up 1.5% in a month', move: 1 });
    expect(moved(live('dollar', { unit: 'usd', value: 0.66, previous: 0.659, period: '2026-12-17', chartHistory: chartHistory.slice(1) })))
      .toEqual({ text: '', move: 0 });
  });

  it('names what a figure is where its name does not say, and the companion series', () => {
    expect(companionWords(live('homeLoanRate', { value: 9.27, previous: 9.27, period: '2026-11' }), [])).toBe('Standard variable rate');
    expect(companionWords(live('commodityPrices', { value: 3.8, previous: 2.1, period: '2026-11' }), [])).toBe('RBA index');
    expect(companionWords(live('termsOfTrade', { value: -2, previous: 1, period: '2026-Q3' }), [])).toBe('Export against import prices');
    expect(companionWords(live('currentAccount', { value: -5, previous: -4.4, period: '2026-Q3' }), [])).toBe('Share of GDP');
    expect(companionWords(JUNE_2026.find((i) => i.id === 'cpi')!, JUNE_2026)).toBe('Trimmed mean 3.6%');
    // A year's growth says its own quarter, not how the year moved.
    expect(moved(JUNE_2026.find((i) => i.id === 'gdp')!)).toEqual({ text: '+0.4% in the quarter', move: 1 });
  });

  it('takes no side: a rise in unemployment and a rise in growth are drawn in the same ink, on the tile and in its opened figure', () => {
    const history = [{ period: '2026-08', value: 4.7 }, { period: '2026-09', value: 5.0 }];
    const read = readEconomy(JUNE_2026.map((i) => i.id === 'unemployment' ? { ...i, value: 5.0, previous: 4.7, history } : i));
    const { container } = render(<EconomyReport read={read} today="2026-12-15" />);
    const cards = container.querySelector('[data-testid="economy-cards"]')!;
    expect(cards.textContent).toContain('Unemployment');
    expect(cards.querySelector('[class*="text-positive"], [class*="text-negative"], [class*="stroke-positive"], [class*="stroke-negative"]')).toBeNull();
    cleanup();
    render(<EconomyFigure read={read} id="unemployment" today="2026-12-15" />);
    expect(screen.getByText('Up 0.3 pts').className).not.toMatch(/positive|negative/);
    cleanup();
    render(<EconomyFigure read={read} id="gdp" today="2026-12-15" />);
    expect(screen.getByText('+0.4% in the quarter').className).not.toMatch(/positive|negative/);
  });
});
