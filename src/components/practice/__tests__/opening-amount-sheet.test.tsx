// @vitest-environment jsdom
/** Practice lets a person change what they start with, until the first pretend trade or order. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaperAccountPanel } from '@/components/paper-bot/PaperAccountPanel';
import type { Account } from '@/components/paper-bot/paper-bot-types';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const untouched: Account = {
  positions: [], totalInvested: 0, marketValue: 0, unrealisedPnl: 0, unrealisedPnlPct: 0, openPositions: 0, fillCount: 0, startingEquity: 5000, equity: 5000, equityCurve: [5000],
  realisedPnl: 0, closedTrades: 0, winRate: 0, avgWin: 0, avgLoss: 0, expectancy: 0, dataSource: 'persisted', currency: 'USD',
};
const ROW = /^Change what you start with/;
const panel = (account: Account, onReload: (() => Promise<void>) | undefined = async () => {}) => <PaperAccountPanel account={account} closing={null} onClosePosition={() => {}} onReload={onReload} />;

/** The page, which reads the account again after a change. */
function Page() {
  const [amount, setAmount] = useState(5000);
  return panel({ ...untouched, startingEquity: amount, equity: amount, equityCurve: [amount] }, async () => setAmount(kept));
}
let kept = 5000;

describe('what a practice account starts with', () => {
  it('is changed in the drawn sheet, and the page then shows what the server kept', async () => {
    const sent = vi.fn(async (_address: string, init: RequestInit) => {
      kept = (JSON.parse(String(init.body)) as { startWith: number }).startWith;
      return Response.json({ ok: true });
    });
    vi.stubGlobal('fetch', sent);
    render(<Page />);
    fireEvent.click(screen.getByRole('button', { name: ROW }));
    expect(screen.getByRole('dialog', { name: 'What do you want to start with?' })).toBeTruthy();
    const box = screen.getByRole<HTMLInputElement>('textbox', { name: 'Amount in US dollars' });
    expect(box.value).toBe('5,000');
    expect(screen.getByText("You can't change this after your first pretend trade or order.")).toBeTruthy();
    fireEvent.change(box, { target: { value: '8,000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start with US$8,000' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent.mock.calls.map(([address, init]) => [init.method, address, init.body])).toEqual([['PATCH', '/api/trading/paper-account', '{"startWith":8000}']]);
    expect(screen.getByText('You start with US$8,000')).toBeTruthy();
    expect(screen.getByText('US$8,000.00')).toBeTruthy();
  });

  it('says which amounts it takes, and sends nothing until one is typed', () => {
    const sent = vi.fn();
    vi.stubGlobal('fetch', sent);
    render(panel({ ...untouched, currency: 'AUD' }));
    fireEvent.click(screen.getByRole('button', { name: ROW }));
    const box = screen.getByRole('textbox', { name: 'Amount in Australian dollars' });
    fireEvent.change(box, { target: { value: '100' } });
    expect(screen.getByText('Enter a whole amount from A$500 to A$10,000,000.')).toBeTruthy();
    const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Start with this amount' });
    expect(button.disabled).toBe(true);
    fireEvent.submit(box.closest('form')!);
    expect(sent).not.toHaveBeenCalled();
  });

  it('keeps the sheet open with the reason when it was not changed, or when the answer never came', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({ ok: false, reason: 'Nothing was changed because Lyra could not save the amount, so try again.' }, { status: 503 })));
    render(panel(untouched));
    fireEvent.click(screen.getByRole('button', { name: ROW }));
    fireEvent.click(screen.getByRole('button', { name: 'Start with US$5,000' }));
    expect(await screen.findByText('Nothing was changed because Lyra could not save the amount, so try again.')).toBeTruthy();
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new Error('offline'))));
    fireEvent.click(await screen.findByRole('button', { name: 'Start with US$5,000' }));
    expect(await screen.findByText('Lyra cannot tell if the amount was saved, so check it on your practice account before you try again.')).toBeTruthy();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it.each<[string, Partial<Account>]>([
    ['a share is held', { openPositions: 1, positions: [{ symbol: 'NVDA', quantity: 1, avgEntryPrice: 100, currentPrice: 120, marketValue: 120, unrealisedPnl: 20, unrealisedPnlPct: 20 }] }],
    ['a trade has closed', { closedTrades: 1 }],
    ['an order is waiting', { waiting: [{ id: 'o', symbol: 'NVDA', quantity: 1, limit: 100, currency: 'USD', setAside: 101, endsOn: '2027-03-08' }], setAside: 101 }],
    ['a trade was sold and Lyra has no rate to count it', { fillCount: 1, notCounted: ['BHP.AX'] }],
    ['an order ended with nothing bought', { ordered: true }],
  ])('is fixed once %s, and the page says so in place of the row', (_when, over) => {
    render(panel({ ...untouched, startingEquity: 8000, ...over }));
    expect(screen.queryByRole('button', { name: ROW })).toBeNull();
    expect(screen.getAllByText("You started with US$8,000, and that can't be changed now.")).toHaveLength(1);
  });

  it('is not offered, and nothing is said about it, when nobody is signed in', () => {
    render(panel({ ...untouched, dataSource: 'demo', signedOut: true }));
    expect(screen.queryByRole('button', { name: ROW })).toBeNull();
    expect(screen.queryByText(/^You started with/)).toBeNull();
  });

  it('stays on the page as a figure once there is a trade', () => {
    render(panel({ ...untouched, startingEquity: 8000, closedTrades: 1 }));
    expect(screen.getByText('Started with').parentElement?.textContent).toBe('Started withUS$8,000');
  });
});
