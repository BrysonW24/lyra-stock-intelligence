// @vitest-environment jsdom
/** The practice trade shown under a real buy: only one that came first, and never as the cause. */
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PracticeReviewRow, PractisedFirst, practiceByTrade } from '../PractisedFirst';
import type { TradeLog } from '../TradeRow';
import type { PretendTrade } from '@/lib/trading/pretend-trades';

afterEach(cleanup);

const practice = (over: Partial<PretendTrade> = {}): PretendTrade => ({
  id: 'p', symbol: 'TXN', reason: null, lyraReasons: null, currency: 'USD', boughtOn: '2026-09-28', countedFrom: '2026-09-28', daysIn: 60, boughtPrice: 190, indexSymbol: 'QQQ',
  steps: [{ days: 60, dueOn: '2026-12-22', state: 'in', late: false, move: { pct: 9.6, indexPct: 6.3 } }], latest: { days: 60, pct: 9.6, indexPct: 6.3 }, stop: null, target: null, sold: null, atSale: null, ...over,
});
const log = (id: string, traded_on: string | null, over: Partial<TradeLog> = {}): TradeLog => ({
  id, symbol: 'TXN', side: 'buy', notional_value: 100, quantity_delta: 1, fill_price: 100, cash_delta: -100, status: 'applied', source: null, created_at: '2026-12-30T12:00:00Z', undone_at: null, traded_on, ...over,
});

describe('which real buy it sits under', () => {
  it('is the first buy after the practice, once', () => {
    const shown = practiceByTrade([log('later', '2026-12-20'), log('first', '2026-12-10'), log('before', '2026-09-01')], [practice()]);
    expect([...shown.keys()]).toEqual(['first']);
  });

  it('is none for a sale, an undone buy, another stock, the same day, or a day the reader did not give', () => {
    const none = [log('a', '2026-12-10', { side: 'sell' }), log('b', '2026-12-10', { status: 'undone' }), log('c', '2026-12-10', { symbol: 'AMD' }), log('d', '2026-09-28'), log('e', '2026-12-30'), log('f', null)];
    expect(practiceByTrade(none, [practice()]).size).toBe(0);
  });
});

describe('what it says', () => {
  it('gives the practice result beside the fund, and the way to it', () => {
    render(<PractisedFirst trade={practice()} now={new Date('2026-12-31T00:00:00Z')} />);
    const words = document.body.textContent ?? '';
    expect(words).toContain('You practised TXN first+9.6%');
    expect(words).toContain('28 Sep to 22 Dec · Nasdaq-100 fund +6.3%');
    expect(words).not.toMatch(/because|led to|thanks to/i);
    expect(screen.getByRole('link', { name: 'See how the practice went' }).getAttribute('href')).toBe('/track-record/trade/p');
  });

  it('gives no figure before there is one', () => {
    render(<PractisedFirst trade={practice({ steps: [], latest: null })} now={new Date('2026-12-31T00:00:00Z')} />);
    expect(document.body.textContent).toContain('no result yet');
    expect(document.body.textContent).not.toContain('%');
  });

  it('leads to Practice review only once a trade has finished', () => {
    render(<PracticeReviewRow finished={0} />);
    expect(document.body.textContent).toBe('');
    render(<PracticeReviewRow finished={9} />);
    expect(screen.getByRole('link', { name: /Practice review/ }).getAttribute('href')).toBe('/track-record/practice-review');
  });
});
