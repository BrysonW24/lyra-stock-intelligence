// @vitest-environment jsdom
/** The Plan a trade mockup's words: what "Nothing fits" says and does next, and "warning" counted right. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TradePlanCard, type PlanSymbolContext } from '@/components/plan/TradePlanCard';
import { installMemoryStorage } from '../../../../tests/setup/memory-storage';

vi.mock('@/lib/supabase/client', () => ({ isSupabaseConfigured: () => false, createSupabaseBrowserClient: () => null }));

beforeEach(() => {
  installMemoryStorage();
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve(new Response('{}', { status: 200 }))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const outcome = { winRatePct: 55, avgWinPct: 9, avgLossPct: 5 };
const names: PlanSymbolContext[] = [
  { symbol: 'ADBE', name: 'Adobe', close: 420, status: 'watchlist_setup', outcome, provenance: 'illustrative' },
  { symbol: 'AMD', name: 'Advanced Micro Devices', close: 160, status: 'strong_setup', outcome, provenance: 'measured' },
  { symbol: 'LOSS', name: 'Loser', close: 50, status: 'strong_setup', outcome: { winRatePct: 30, avgWinPct: 2, avgLossPct: 6 }, provenance: 'measured' },
];
const card = (accountSize: number) =>
  render(<TradePlanCard symbols={names} defaultAccountSize={accountSize} baseCurrency="USD" defaultMaxPositionPct={20} hasCapitalOnFile />);
const pick = (symbol = 'ADBE') => fireEvent.click(screen.getByRole('button', { name: new RegExp('^' + symbol) }));

describe('the plan, as drawn', () => {
  it('Nothing fits: says so and what to change, then draws one share against the limit', () => {
    card(1000);
    pick();
    // One sentence a line, as the kit's notice sets them (its last two words kept together).
    const note = screen.getByText('No whole share fits.').closest('[role="status"]');
    expect(Array.from(note?.querySelectorAll('.block') ?? [], (line) => line.textContent?.replace(/\s+/g, ' '))).toEqual([
      'No whole share fits.',
      'Raise a limit, or allow part shares.',
    ]);
    // One $420 share is 42% of the $1,000 account, past the 20% limit in the middle of the track, so it fills the track.
    const bar = within(screen.getByRole('region', { name: 'One share, against your limit' }));
    expect(bar.getByText('ADBE in your US$1,000').nextElementSibling?.textContent).toBe('42.0%');
    expect(bar.getByRole('img').getAttribute('aria-label')).toBe('One share of ADBE in your US$1,000: 42.0%, your limit 20%');
    expect(bar.getByText('Limit 20%')).toBeTruthy();
    expect(document.querySelector<HTMLElement>('[data-range-fill="One share"]')?.style.width).toBe('100%');
    expect(document.querySelector<HTMLElement>('[data-range-mark]')?.style.left).toBe('50%');
  });

  it('draws no share against a limit it is inside of, when the cash and the stop are what leave no room', () => {
    // $300 of cash left buys 0.71 of a $420 share, and 1% at risk with a stop at $250 allows less. The share is 4.2% of the account.
    render(<TradePlanCard symbols={names} defaultAccountSize={10000} heldValue={9700} baseCurrency="USD" defaultMaxPositionPct={20} hasCapitalOnFile />);
    pick();
    fireEvent.change(screen.getByLabelText('Get out at (stop)'), { target: { value: '250' } });
    expect(screen.getByText('No whole share fits.')).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'One share, against your limit' })).toBeNull();
  });

  it('Nothing fits goes once part shares are allowed, as its last line says', () => {
    card(1000);
    pick();
    fireEvent.click(screen.getByRole('button', { name: /^Your limits/ }));
    fireEvent.click(screen.getByLabelText(/Whole shares only/));
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(screen.queryByText(/share fits/)).toBeNull();
    expect(screen.queryByRole('region', { name: 'One share, against your limit' })).toBeNull();
  });

  it('counts warnings in More as "1 more warning" and "2 more warnings"', () => {
    // 1% of $2,000 is $20: one share loses $16.83 at $150, costs included.
    card(2000);
    pick('AMD');
    fireEvent.change(screen.getByLabelText(/^Get out at/), { target: { value: '150' } });
    expect(screen.getByText(/more warning/).textContent).toBe('1 more warning · Costs and the average result');
    cleanup();
    card(1000);
    pick('AMD');
    expect(screen.getByText(/more warning/).textContent).toBe('2 more warnings · Costs and the average result');
  });
});
