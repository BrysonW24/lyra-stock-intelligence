// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { HoldingLine } from '@/components/portfolio/HoldingLine';
import type { PortfolioHolding } from '@/types/scanner';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.useRealTimers(); });

import { AgainstIndexCard } from '@/components/portfolio/AgainstIndexCard';
import { forgetPortfolioFrame } from '@/lib/request-portfolio-frame';

it.each(['holding', 'index'])('recovers the %s chart after a stalled price body and a keyboard retry', async (kind) => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T04:00:00Z'));
  forgetPortfolioFrame();
  const symbol = kind === 'holding' ? 'SLOW' : 'DELAY';
  const holding = { id: 'timeout-lot', symbol, quantity: 10, averagePrice: 100,
    currentPrice: 150, marketValue: 1500, unrealisedPnl: 500, unrealisedPnlPercent: 50,
    portfolioWeight: 100, currency: 'USD', purchaseDate: '2026-11-03',
  } as unknown as PortfolioHolding;
  const dates = ['2026-11-02', '2026-11-03', '2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01', '2026-12-08', '2026-12-15', '2026-12-23'];
  const closes = [95,100,110,105,112,120,130,140,150];
  const index = { dates, closes: [98,100,110,117,118,119,119,120,120] };
  let reads = 0;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/holdings/closes') {
      if (++reads === 1) return { ok: true, json: () => new Promise<never>(() => {}) };
      return { ok: true, json: async () => ({ closes: { [symbol]: { dates, closes } } }) };
    }
    if (url === '/api/holdings/actions') return { ok: true, json: async () => ({ actions: {} }) };
    return { ok: true, json: async () => ({ audPerUsd: 1, rateSession: dates[8], indices: { USD: index, AUD: null } }) };
  });
  const { container } = render(kind === 'holding' ? <HoldingLine holding={holding} book={[holding]} account={false} /> :
    <AgainstIndexCard holdings={[holding]} />);
  const panel = container.querySelector(kind === 'holding' ? '[data-holding-line]' : '[data-against-index]')!;
  expect(screen.getByText('Reading the daily prices')).toBeTruthy();
  await act(async () => { await vi.advanceTimersByTimeAsync(9_999); });
  expect(panel.getAttribute('aria-busy')).toBe('true');
  await act(async () => { await vi.advanceTimersByTimeAsync(1); });
  expect(panel.getAttribute('aria-busy')).toBeNull();
  expect(panel.querySelector('[data-room-state] [data-price-chart]')).toBeNull();
  const retry = screen.getByRole('button', { name: 'Try again' });
  retry.focus();
  fireEvent.click(retry, { detail: 0 });
  await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  expect(reads).toBe(2);
  expect(document.activeElement).toBe(panel);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  if (kind === 'holding') expect(panel.querySelector('[data-room-state] [data-price-chart]')).toBeTruthy();
  else expect(screen.getByText('+30.0 points')).toBeTruthy();
});
