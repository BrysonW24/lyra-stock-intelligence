// @vitest-environment jsdom
/** "Practice trading" on Home with no accounts: the trades are in this browser, so Home asks for them from there. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PracticeOnDevice } from '@/components/simple/PracticeOnDevice';
import { emptyPaperAccountSummary } from '@/lib/trading/paper-account-store';

const ask = vi.fn();
beforeEach(() => {
  localStorage.clear();
  ask.mockReset();
  vi.stubGlobal('fetch', ask);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
const hold = () => localStorage.setItem('lyra.practice.book', JSON.stringify({ fills: 1 }));

it('says there are none, and asks nothing, when this device holds none', async () => {
  render(<PracticeOnDevice />);
  expect(await screen.findByText('No practice trades yet')).toBeTruthy();
  expect(ask).not.toHaveBeenCalled();
});

it('shows what this device holds, with its currency', async () => {
  hold();
  ask.mockResolvedValue(new Response(JSON.stringify({ ...emptyPaperAccountSummary(), currency: 'USD', fillCount: 1, openPositions: 1, equity: 4992.04 })));
  render(<PracticeOnDevice />);
  expect(screen.queryByText('No practice trades yet')).toBeNull();
  expect(await screen.findByText('US$4,992.04')).toBeTruthy();
});

it('says it could not be read when it could not, never that there are none', async () => {
  hold();
  ask.mockRejectedValue(new TypeError('Failed to fetch'));
  render(<PracticeOnDevice />);
  expect(await screen.findByText('Could not be read just now')).toBeTruthy();
  expect(screen.queryByText('No practice trades yet')).toBeNull();
});

it('says a first buy is waiting, never that there are none', async () => {
  localStorage.setItem('lyra.practice.book', JSON.stringify({ fills: 0, orderChanges: 1 }));
  ask.mockResolvedValue(new Response(JSON.stringify({ ...emptyPaperAccountSummary(), currency: 'USD', waiting: [{ id: 'a', symbol: 'NWRB', quantity: 7, limit: null, currency: 'USD', setAside: 703.7, endsOn: '2027-01-08' }], setAside: 703.7 })));
  render(<PracticeOnDevice />);
  expect(await screen.findByText('1 pretend order waiting')).toBeTruthy();
  expect(screen.queryByText('No practice trades yet')).toBeNull();
});
