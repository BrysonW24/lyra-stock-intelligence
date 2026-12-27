// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeLogView } from '@/components/trades/TradeLogView';
import { loadLocalHoldings } from '@/lib/local-portfolio';
import { loadLocalTradeLogs } from '@/lib/local-trades';
import { loadOnboardingSummary, saveOnboardingSummary } from '@/lib/onboarding-summary';

beforeEach(() => {
  saveOnboardingSummary({
    onboarded: true,
    tradedBefore: 'yes',
    portfolioCount: 0,
    watchlistCount: 0,
    capital: { baseCurrency: 'USD', cashAvailable: 1000 },
  });
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    if (url === '/api/trades') return { json: async () => ({ demo: true }) };
    if (url === '/api/trades/reasons') return { json: async () => ({ ok: true, reasons: [] }) };
    return { json: async () => ({ valid: true, price: 150 }) };
  }));
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
});

async function logBuy(symbol: string, shares: string) {
  fireEvent.click(await screen.findByRole('button', { name: 'Log a trade' }));
  expect(screen.getByRole('dialog', { name: 'Log a trade' })).toBeTruthy();
  expect(screen.getByRole('form', { name: 'Log a trade' })).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Ticker'), { target: { value: symbol } });
  fireEvent.change(screen.getByLabelText('Shares'), { target: { value: shares } });
  fireEvent.change(screen.getByLabelText('Price per share'), { target: { value: '150' } });
  fireEvent.click(screen.getByRole('button', { name: 'Log trade' }));
  await screen.findByText(`Logged: bought ${shares} ${symbol} at US$150.00. Undo it from the list below.`);
}

function undoTrade(trade: RegExp) {
  const opener = screen.getByRole('button', { name: trade });
  const row = opener.closest('li')!;
  if (opener.getAttribute('aria-expanded') === 'false') fireEvent.click(opener);
  fireEvent.click(within(row).getByRole('button', { name: 'Undo trade' }));
  expect(screen.getByRole('dialog', { name: 'Undo this trade?' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  return row;
}

describe('Solo Trade log Undo', () => {
  it('keeps newest first until sorted and still undoes the selected trade', async () => {
    render(<TradeLogView />);
    await logBuy('AMD', '1');
    await logBuy('NVDA', '1');

    const firstTrade = (list: string) => within(screen.getByRole('region', { name: list })).getAllByRole('listitem')[0]!.textContent;
    const sortBy = (now: string, next: string) => {
      fireEvent.click(screen.getByRole('button', { name: `Sort: ${now}` }));
      fireEvent.click(within(screen.getByRole('dialog', { name: 'Sort' })).getByRole('radio', { name: next }));
    };
    expect(firstTrade('Trade log, newest first')).toContain('NVDA');
    sortBy('newest', 'Oldest');
    expect(firstTrade('Trade log, oldest first')).toContain('AMD');
    sortBy('oldest', 'Newest');
    expect(firstTrade('Trade log, newest first')).toContain('NVDA');
    sortBy('newest', 'Ticker');
    expect(firstTrade('Trade log, by ticker')).toContain('AMD');
    undoTrade(/BUY AMD/);
    await screen.findByText(/Trade undone for AMD/);
    expect(loadLocalHoldings()).toMatchObject([{ symbol: 'NVDA', quantity: 1 }]);
  });

  it('opens the journal on demand and leaves holdings untouched when Undo is cancelled', async () => {
    render(<TradeLogView solo />);
    await logBuy('AMD', '2');
    expect(screen.queryByRole('region', { name: 'Decision journal' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /BUY AMD.*reason/ }));
    expect(await screen.findByLabelText('Your reason for the AMD trade')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo trade' }));
    const dialog = screen.getByRole('dialog', { name: 'Undo this trade?' });
    expect(dialog.textContent).toContain('AMDBought 2 at US$150.00');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(loadLocalTradeLogs()[0].status).toBe('applied');
    expect(loadOnboardingSummary()?.capital?.cashAvailable).toBe(700);
    expect(loadLocalHoldings()).toMatchObject([{ symbol: 'AMD', quantity: 2 }]);
  });

  it('announces reversal of the just-logged trade and restores the book', async () => {
    render(<TradeLogView />);

    await logBuy('AMD', '2');
    expect(loadLocalHoldings()).toMatchObject([{ symbol: 'AMD', quantity: 2 }]);
    expect(loadOnboardingSummary()?.capital?.cashAvailable).toBe(700);

    const row = undoTrade(/BUY AMD/);
    const confirmation = await screen.findByText(/Trade undone for AMD/);
    expect(confirmation.closest('[role="status"]')).not.toBeNull();
    expect(within(row).getByText('Undone')).toBeTruthy();
    expect(screen.queryByText(/^Logged:/)).toBeNull();
    expect(loadLocalTradeLogs()).toMatchObject([{ symbol: 'AMD', status: 'undone' }]);
    expect(loadLocalHoldings()).toEqual([]);
    expect(loadOnboardingSummary()?.capital?.cashAvailable).toBe(1000);
  });

  it('keeps the acknowledgement for an applied trade through a failed undo and an unrelated successful undo', async () => {
    render(<TradeLogView />);
    await logBuy('NVDA', '1');
    await logBuy('AMD', '1');
    await logBuy('AMD', '2');

    undoTrade(/BUY AMD\s*1 sh/);
    expect(screen.getByRole('alert').textContent).toContain('newest first');
    expect(screen.queryByText(/Trade undone for/)).toBeNull();
    expect(loadOnboardingSummary()?.capital?.cashAvailable).toBe(400);

    undoTrade(/BUY NVDA/);
    await screen.findByText(/Trade undone for NVDA/);
    expect(screen.getByText(/^Logged: bought 2 AMD/)).toBeTruthy();
    expect(loadLocalHoldings()).toMatchObject([{ symbol: 'AMD', quantity: 3 }]);
    expect(loadOnboardingSummary()?.capital?.cashAvailable).toBe(550);
  });
});
