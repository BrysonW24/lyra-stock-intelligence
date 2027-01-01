// @vitest-environment jsdom
/** An undo on an account whose answer was lost: the log is read again, and what is said goes by the saved row. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradeLogView } from '@/components/trades/TradeLogView';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/lib/request-holding-closes', () => ({ requestHoldingCloses: async () => null }));

const TRADE = {
  id: 'trade-1', symbol: 'AMD', side: 'buy', notional_value: 300, quantity_delta: 2, fill_price: 150, cash_delta: -300, status: 'applied', source: 'chat',
  created_at: '2026-12-01T03:00:00Z', undone_at: null, currency: 'USD',
};
const says = (body: object, status = 200) => new Response(JSON.stringify(body), { status });
const lost = () => { throw new TypeError('Failed to fetch'); };

let saved: 'applied' | 'undone';
let unreadable: boolean;
let undos: number;

/** The account's log, with the answer the undo gets. `landed` is whether the undo was saved all the same. */
function account(answer: () => Response, { landed = false, thenUnreadable = false } = {}) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (url !== '/api/trades') return says({ ok: true, reasons: [], trades: [] });
    if (init?.method === 'DELETE') {
      undos += 1;
      if (landed) saved = 'undone';
      unreadable = thenUnreadable;
      return answer();
    }
    return unreadable ? lost() : says({ ok: true, logs: [{ ...TRADE, status: saved, undone_at: saved === 'undone' ? '2026-12-02T03:00:00Z' : null }] });
  }));
}

async function undoIt() {
  const opener = await screen.findByRole('button', { name: /BUY AMD/ });
  if (opener.getAttribute('aria-expanded') === 'false') fireEvent.click(opener);
  fireEvent.click(within(opener.closest('li')!).getByRole('button', { name: 'Undo trade' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Undo this trade?' })).getByRole('button', { name: 'Undo' }));
}

beforeEach(() => {
  installMemoryStorage();
  saved = 'applied';
  unreadable = false;
  undos = 0;
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('an undo with no clear answer', () => {
  it.each([
    ['the connection dropped', lost],
    ['the database gave no clear answer', () => says({ ok: false, unsure: true, error: 'x' }, 400)],
    ['the server broke', () => says({ ok: false, error: 'x' }, 500)],
  ])('says the trade is undone when %s and the row says so', async (_, answer) => {
    account(answer, { landed: true });
    render(<TradeLogView />);
    await undoIt();
    const said = (await screen.findByText('Trade undone for AMD.')).closest('[role="status"]')!;
    // What the undo moved was in the lost answer, so nothing is claimed about it.
    expect(said.textContent).toContain('Check your shares and cash in Portfolio.');
    expect(said.textContent).not.toContain('restored');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(undos).toBe(1);
  });

  it('says it is not undone when the row is still there, and it can be tried again', async () => {
    account(lost);
    render(<TradeLogView />);
    await undoIt();
    expect((await screen.findByRole('alert')).textContent).toBe('Lyra read your log again and the AMD trade is not undone, so you can try again.');
    expect(screen.queryByText('Trade undone for AMD.')).toBeNull();

    account(() => says({ ok: true, data: {} }), { landed: true });
    await undoIt();
    expect(await screen.findByText('Trade undone for AMD.')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('claims neither when the log cannot be read, and keeps the list on the page', async () => {
    account(lost, { landed: true, thenUnreadable: true });
    render(<TradeLogView />);
    await undoIt();
    expect((await screen.findByRole('alert')).textContent).toBe('Lyra could not confirm the AMD trade was undone, so check your trade log before you try again.');
    expect(screen.queryByText('Trade undone for AMD.')).toBeNull();
    expect(screen.getByRole('button', { name: /BUY AMD/ })).toBeTruthy();
  });

  it('still gives the reason for an undo that was refused', async () => {
    account(() => says({ ok: false, error: 'Undo the newest AMD trade first.' }, 400));
    render(<TradeLogView />);
    await undoIt();
    await waitFor(() => expect(screen.getByRole('alert').textContent).toBe('Undo the newest AMD trade first.'));
  });
});
