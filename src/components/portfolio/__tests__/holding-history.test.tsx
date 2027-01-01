// @vitest-environment jsdom
/** The history of a holding and the list of all changes, as a person uses them (holding-history-v3.html). Every figure is made up. */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ usePathname: () => '/portfolio', useRouter: () => ({ push: vi.fn(), back: vi.fn(), refresh: vi.fn() }) }));

import { AllChangesView } from '@/components/portfolio/AllChangesView';
import { HoldingHistoryPage, HoldingHistoryRow, historyKey, historyOf } from '@/components/portfolio/HoldingHistory';
import type { HoldingChange, Lot } from '@/lib/holding-history';
import type { PortfolioHolding } from '@/types/scanner';

const lot = (symbol: string, shares: number, price: number, over: Partial<Lot> = {}): Lot => ({ symbol, shares, price, fee: 5, day: '2027-03-02', currency: 'USD', held: true, ...over });
const CHANGES: HoldingChange[] = [
  { id: 1, lot: 'a', kind: 'added', before: null, after: lot('NVDA', 10, 130), at: '2027-01-11T22:00:00Z' },
  { id: 2, lot: 'b', kind: 'added', before: null, after: lot('NVDA', 12, 128), at: '2027-03-03T01:00:00Z' },
  { id: 3, lot: 'b', kind: 'changed', before: lot('NVDA', 12, 128), after: lot('NVDA', 10, 128), at: '2027-03-16T22:14:00Z' },
  { id: 4, lot: 'c', kind: 'removed', before: lot('CBA.AX', 20, 158, { currency: 'AUD' }), after: null, at: '2027-05-06T01:00:00Z' },
  { id: 5, lot: 'b', kind: 'changed', before: lot('NVDA', 10, 128), after: lot('NVDA', 6, 128), at: '2027-05-20T01:00:00Z' },
];
const READY = { ok: true, changes: CHANGES, held: [{ lot: 'a', symbol: 'NVDA', shares: 10 }, { lot: 'b', symbol: 'NVDA', shares: 6 }] };
const NVDA = { id: 'a', symbol: 'NVDA', quantity: 10, averagePrice: 130, currency: 'USD' } as unknown as PortfolioHolding;

let answer: { status?: number; body: unknown } | 'offline';
let asked: string[];
const width = (laptop: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({ matches: laptop && query.includes('min-width'), addEventListener: () => {}, removeEventListener: () => {} }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-06-01T02:00:00Z') });
  answer = { body: READY };
  asked = [];
  width(false);
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    asked.push(String(url));
    if (answer === 'offline') throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, '', '/');
});

const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 0)); });
/** The page as Portfolio holds it: what is opened is a key, and Back gives the last one up. */
function Opened({ account = true }: { account?: boolean }) {
  const [keys, setKeys] = useState([historyKey('NVDA')]);
  return <HoldingHistoryPage symbol="NVDA" account={account} change={historyOf(keys.at(-1)!)!.change} onOpen={(key) => setKeys((all) => [...all, key])} onBack={() => setKeys((all) => all.slice(0, -1))} />;
}
const open = async (account = true) => {
  render(<Opened account={account} />);
  await settle();
};
const entries = () => [...document.querySelectorAll<HTMLElement>('[data-entry]')];
const press = async (element: HTMLElement) => {
  fireEvent.click(element);
  await settle();
};
const entry = (id: number) => within(document.querySelector<HTMLElement>(`[data-entry="${id}"]`)!).getByRole('button');

describe('the way in', () => {
  const row = async (account: boolean) => {
    const onOpen = vi.fn();
    render(<ul><HoldingHistoryRow holding={NVDA} account={account} onOpen={onOpen} /></ul>);
    await settle();
    return onOpen;
  };

  it('says when the last entry was and how many there are, and opens the company’s history', async () => {
    const onOpen = await row(true);
    // The row says it is reading until the answer is in, so the count is waited for.
    expect(await screen.findByText('4 entries')).toBeTruthy();
    const button = screen.getByRole('button', { name: /History of NVDA/ });
    expect(button.textContent).toContain('Last one 20 May');
    expect(button.textContent).toContain('4 entries');
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith('history:NVDA');
  });

  it('never reads a history that did not load as no changes', async () => {
    answer = { status: 503, body: { ok: false } };
    await row(true);
    expect(screen.getByRole('button').textContent).toContain('Your history did not load');
  });

  it('asks for nothing on a device with no account', async () => {
    await row(false);
    expect(screen.getByRole('button').textContent).toContain('Needs an account');
    expect(asked).toEqual([]);
  });
});

describe('one holding', () => {
  it('shows what is held, the line, and every entry newest first', async () => {
    await open();
    expect(screen.getByText('16 shares')).toBeTruthy();
    expect(screen.getByText('4 entries since 12 Jan 2027')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Shares saved: 10 on 12 Jan 2027, 22 on 3 Mar 2027, 20 on 17 Mar 2027, 16 on 20 May 2027' })).toBeTruthy();
    expect(entries().map((row) => row.dataset.entry)).toEqual(['5', '3', '2', '1']);
    expect(entries()[1]!.textContent).toContain('12 to 10 shares');
    expect(screen.queryByText(/Your history starts on/)).toBeNull();
  });

  it('stands each save at its own place in time, level until the day it was made', async () => {
    await open();
    // 12 Jan to 1 Jun is 140 days; 3 Mar is day 50, 17 Mar day 64 and 20 May day 128.
    const places = [...document.querySelectorAll<HTMLElement>('[data-holding-history-chart] [data-pin]')].map((pin) => parseFloat(pin.style.left));
    expect(places).toEqual([0, 35.7, 45.7, 91.4]);
    expect(document.querySelector('[data-line="shares"]')!.getAttribute('d')).not.toMatch(/[LC]/);
  });

  it('opens a change on its own, and Back puts the keyboard on the row it came from', async () => {
    await open();
    await press(entry(3));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('A change');
    expect(screen.getByText('NVDA · 17 Mar 2027, 9:14am Sydney')).toBeTruthy();
    expect(screen.getByRole('region', { name: 'Shares, before and after' }).textContent).toBe('Before12After10shares');
    expect(within(screen.getByRole('region', { name: 'Not changed' })).getByText('US$128.00')).toBeTruthy();
    expect(screen.getByText('Lyra keeps what changed, not why.')).toBeTruthy();
    await press(screen.getByRole('button', { name: 'Back' }));
    expect(document.activeElement).toBe(entry(3));
    // The list was not asked for again.
    expect(asked).toEqual(['/api/portfolio/history']);
  });

  it('sets two things that changed at once in a table', async () => {
    answer = { body: { ...READY, changes: [{ id: 6, lot: 'a', kind: 'changed', before: lot('NVDA', 10, 130, { day: null }), after: lot('NVDA', 10, 125), at: '2027-02-09T08:40:00Z' }] } };
    await open();
    await press(entry(6));
    const table = screen.getByRole('table', { name: 'What changed, before and after' });
    expect(within(table).getAllByRole('row').slice(1).map((row) => [...row.children].map((cell) => cell.textContent))).toEqual([
      ['Price paid', 'US$130.00', 'US$125.00'], ['Day bought', 'No day', '2 Mar 2027'],
    ]);
  });

  it('says when the history starts for a holding older than the record', async () => {
    answer = { body: { ...READY, changes: [] } };
    await open();
    expect(screen.getByText('No change since 1 Jan 2027')).toBeTruthy();
    expect(screen.getByText('Your history starts on 1 Jan 2027.')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Shares saved/ })).toBeNull();
  });

  it('shows the newest entry beside the list on a laptop, then the one pressed', async () => {
    width(true);
    await open();
    const beside = () => document.querySelector('[data-beside]')!;
    expect(beside().querySelector('h2')!.textContent).toBe('Changed 20 May 2027, 11:00am Sydney');
    await press(entry(3));
    expect(beside().querySelector('h2')!.textContent).toBe('Changed 17 Mar 2027, 9:14am Sydney');
    expect(entry(3).getAttribute('aria-current')).toBe('true');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('History');
  });
});

describe('when there is nothing to show', () => {
  it('says it did not load, and tries again', async () => {
    answer = 'offline';
    await open();
    expect(screen.getByRole('alert').textContent).toContain('Your holdings are not affected.');
    answer = { body: READY };
    await press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('16 shares')).toBeTruthy();
  });

  it('says so when no changes are kept', async () => {
    answer = { body: { ok: true, changes: [], held: [] } };
    await open();
    expect(screen.getByText('No changes kept yet')).toBeTruthy();
  });

  it('says it needs an account on a device, and asks for nothing', async () => {
    await open(false);
    expect(screen.getByText('History needs an account')).toBeTruthy();
    expect(asked).toEqual([]);
  });

  it('asks a signed-out reader to sign in', async () => {
    answer = { status: 401, body: { ok: false } };
    await open();
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
  });
});

describe('all changes', () => {
  it('lists every company by month, with the one that was removed', async () => {
    render(<AllChangesView account />);
    await settle();
    expect(screen.getAllByRole('heading', { level: 2 }).map((title) => title.textContent)).toEqual(['May 2027', 'March 2027', 'January 2027']);
    expect(document.querySelector('[data-entry="4"]')!.textContent).toMatch(/CBA\.AX20 shares at A\$158\.006 MayRemoved/);
    expect(document.body.textContent).not.toMatch(/\bsold\b/i);
  });

  it('opens an entry at the same address, with no ticker in it', async () => {
    window.history.replaceState(null, '', '/portfolio/history');
    render(<AllChangesView account />);
    await settle();
    await press(entry(4));
    expect(screen.getAllByRole('heading', { level: 1 }).map((title) => title.textContent)[0]).toBe('Removed');
    expect(screen.getByRole('region', { name: 'What it was' }).textContent).toContain('A$158.00');
    expect(`${window.location.pathname}${window.location.search}${window.location.hash}`).toBe('/portfolio/history');
  });
});
