// @vitest-environment jsdom
/** The reader's reason beside the result, what they would change, and every finished practice trade together. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {}, back: () => {} }), usePathname: () => '/track-record/practice-review' }));

import { PracticeReviewView, type OpenGroup } from '../PracticeReview';
import { TradeReview } from '../TradeReview';
import type { TradeNotesState } from '../useTradeNotes';
import type { PretendTradesState } from '../PretendTrades';
import type { KeptReason, TradeNotes } from '@/lib/trading/paper-reasons';
import type { Move, PretendTrade } from '@/lib/trading/pretend-trades';

afterEach(cleanup);

const NOW = new Date('2026-12-23T18:00:00Z');
const step = (days: 5 | 20 | 60, dueOn: string, move: Move | null) => ({ days, dueOn, late: false, move, state: move ? ('in' as const) : ('due' as const) });
const trade = (over: Partial<PretendTrade> = {}): PretendTrade => ({
  id: 'a', symbol: 'TXN', reason: null, lyraReasons: { tags: [], day: '2026-09-28' }, currency: 'USD', boughtOn: '2026-09-28', countedFrom: '2026-09-28', daysIn: 60, boughtPrice: 190, indexSymbol: 'QQQ',
  steps: [step(5, '2026-10-05', { pct: 1, indexPct: 0.5 }), step(20, '2026-10-26', { pct: 4, indexPct: 2 }), step(60, '2026-12-22', { pct: 9.6, indexPct: 6.3 })],
  latest: { days: 60, pct: 9.6, indexPct: 6.3 }, stop: null, target: null, sold: null, atSale: null, ...over,
});
const running = trade({ latest: null, steps: [step(5, '2026-10-05', null), step(20, '2026-10-26', null), step(60, '2026-12-22', null)] });
const REASON: KeptReason = { why: 'Far more people than usual are trading it.', wrongIf: 'fund', wrongWords: null, lookAgainDays: 60, writtenAt: '2026-09-28T15:00:00Z' };
const ready = (over: Partial<TradeNotes> = {}): TradeNotesState => ({ state: 'ready', reasons: {}, reviews: {}, ...over });
const text = () => document.body.textContent ?? '';

describe('the reason, checked', () => {
  const show = (held: PretendTrade, notes: TradeNotesState, onSave = vi.fn(async () => true), now = NOW) => {
    render(<TradeReview trade={held} notes={notes} prices={null} pricesWait={false} onRetry={() => {}} onSave={onSave} now={now} />);
    return onSave;
  };

  it('says a failed read lost nothing, and asks again', () => {
    const again = vi.fn();
    render(<TradeReview trade={trade()} notes={{ state: 'failed' }} prices={null} pricesWait={false} onRetry={again} onSave={vi.fn(async () => true)} now={NOW} />);
    expect(text()).toContain('Your reason and review did not load.');
    expect(text()).toContain('Nothing was lost.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledTimes(1);
  });

  it('puts their words beside what happened', () => {
    show(trade(), ready({ reasons: { a: REASON } }));
    const card = screen.getByRole('heading', { name: 'Your reason, checked' }).closest('section') as HTMLElement;
    expect(within(card).getByText('It trails the index fund')).toBeTruthy();
    expect(within(card).getByText('It did not')).toBeTruthy();
    expect(card.textContent).toContain('TXN +9.6%, fund +6.3%, to 22 Dec');
    expect(card.textContent).toContain('You wrote, 28 SepFar more people than usual are trading it.');
  });

  it('dates words that waited with an order by the day they were written, not the day it bought', () => {
    show(trade({ reasonWrittenOn: '2026-07-06' }), ready({ reasons: { a: REASON } }));
    expect(text()).toContain('You wrote, 6 JulFar more people than usual are trading it.');
    expect(text()).not.toContain('You wrote, 28 Sep');
  });

  it('never marks their own words', () => {
    show(trade(), ready({ reasons: { a: { ...REASON, wrongIf: 'own', wrongWords: 'Sales fall' } } }));
    expect(text()).toContain('Only you can say');
    expect(text()).not.toMatch(/It did\b/);
  });

  it('chooses nothing for them, and saves what they choose with their note', async () => {
    const onSave = show(trade(), ready());
    expect(text()).toContain('You did not write one');
    const save = screen.getByRole('button', { name: 'Save my review' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.click(screen.getByText('Bought too soon'));
    fireEvent.change(screen.getByLabelText('A note to yourself, if you like'), { target: { value: ' Wait. ' } });
    fireEvent.click(save);
    await waitFor(() => expect(onSave).toHaveBeenCalledWith({ change: 'too_soon', note: 'Wait.' }));
  });

  it('keeps their words when a review does not save', async () => {
    show(trade(), ready(), vi.fn(async () => false));
    fireEvent.click(screen.getByText('Bad luck'));
    fireEvent.change(screen.getByLabelText('A note to yourself, if you like'), { target: { value: 'Oil' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my review' }));
    await waitFor(() => expect(text()).toContain('Your review was not saved.'));
    expect((screen.getByLabelText('A note to yourself, if you like') as HTMLTextAreaElement).value).toBe('Oil');
  });

  it('says a late review was due, and waits for them to open it', () => {
    show(trade(), ready({ reasons: { a: REASON } }), undefined, new Date('2026-12-31T18:00:00Z'));
    expect(text()).toContain('Your review was due 22 Dec.');
    expect(screen.queryByText('What would you change?')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Do my review' }));
    expect(screen.getByRole('button', { name: 'Save my review' })).toBeTruthy();
  });

  it('never says a review was due for a trade with no reason written', () => {
    show(trade(), ready(), undefined, new Date('2026-12-31T18:00:00Z'));
    expect(text()).not.toContain('was due');
    expect(screen.getByRole('button', { name: 'Save my review' })).toBeTruthy();
  });

  it('dates the comparison by the day they picked, not by a later result', () => {
    show(trade(), ready({ reasons: { a: { ...REASON, lookAgainDays: 5 } } }));
    expect(text()).toContain('TXN +1.0%, fund +0.5%, to 5 Oct');
  });

  it('shows a review already kept, with no way to change it', () => {
    show(trade(), ready({ reviews: { a: { change: 'crowd', note: 'Read it in a chat.', reviewedAt: '2026-12-23T15:00:00Z' } } }));
    expect(text()).toContain('Followed the crowd');
    expect(text()).toContain('You wrote, 23 DecRead it in a chat.');
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('shows the reason as written before there is a result, and nothing when none was written', () => {
    show(running, ready({ reasons: { a: REASON } }));
    expect(screen.getByRole('heading', { name: 'Your reason, kept as written' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save my review' })).toBeNull();
    cleanup();
    show(running, ready());
    expect(text()).toBe('');
  });

  it('adds nothing to the page where none can be kept', () => {
    show(trade(), { state: 'off' });
    expect(text()).toBe('');
  });
});

describe('Practice review', () => {
  const kept = (trades: PretendTrade[]): PretendTradesState => ({ state: 'ready', trades, counts: { kept: trades.length } }) as unknown as PretendTradesState;
  const show = (read: PretendTradesState, notes: TradeNotesState = ready(), open: OpenGroup = null, onRetry = () => {}) => render(<PracticeReviewView read={read} notes={notes} open={open} onRetry={onRetry} now={NOW} />);
  const two = [trade(), trade({ id: 'b', symbol: 'AMD', sold: { on: '2026-10-20', move: { pct: -6.2, indexPct: 1.4 } } })];
  const reviews: TradeNotes['reviews'] = { b: { change: 'too_soon', note: 'Wait for one up day first.', reviewedAt: '2026-10-27T15:00:00Z' } };

  it('counts squares in both lists and gives no rate', () => {
    show(kept(two), ready({ reviews }));
    expect(text()).toContain('Pretend money · 2 finished trades');
    expect(screen.getByRole('img', { name: '1 ahead, 1 behind' })).toBeTruthy();
    expect(text()).toContain('1 of 2 ahead');
    expect(text()).toContain('Two trades cannot show what works.');
    expect(screen.getAllByText('Price moves only, from Yahoo Finance, before dividends and fees.')).toHaveLength(1);
    expect(text()).not.toMatch(/win rate|average|\d+% of/i);
    expect(screen.getByRole('link', { name: /Bought too soon/ }).getAttribute('href')).toBe('/track-record/practice-review?change=too_soon');
  });

  it('opens one group, each trade to its own page, with what they wrote afterwards', () => {
    show(kept(two), ready({ reviews }), { by: 'change', key: 'too_soon' });
    const list = screen.getByRole('region', { name: 'Bought too soon, 1 finished trade' });
    expect(within(list).getByRole('link').getAttribute('href')).toBe('/track-record/trade/b');
    // Once in the lists and once under the group, which a phone shows alone. The style sheet shows one of them at a time.
    expect(screen.getAllByText('Price moves only, from Yahoo Finance, before dividends and fees.')).toHaveLength(2);
    expect(list.textContent).toContain('-6.2%fund +1.4%');
    expect(text()).toContain('Wait for one up day first.AMD, 27 Oct');
  });

  it('shows the lists when the address names a group there is not', () => {
    show(kept(two), ready(), { by: 'change', key: 'nonsense' });
    expect(text()).toContain('By reason to try it');
    expect(screen.queryByText('What you wrote afterwards')).toBeNull();
  });

  it('names the first check when nothing has finished', () => {
    show(kept([running]));
    expect(text()).toContain('No practice trade has finished');
    expect(text()).toContain('Your first is checked on 5 Oct.');
    expect(screen.getByRole('link', { name: 'Find an idea to try' }).getAttribute('href')).toBe('/radar');
  });

  it('never shows part of a read as all of it', () => {
    const again = vi.fn();
    show(kept(two), { state: 'failed' }, null, again);
    expect(text()).toContain('Your practice trades did not load.');
    expect(text()).not.toContain('finished trade');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(again).toHaveBeenCalledOnce();
  });

  it('says nothing of reviews where none can be kept', () => {
    show(kept(two), { state: 'off' });
    expect(text()).toContain('By reason to try it');
    expect(text()).not.toContain('Not reviewed yet');
  });
});

describe('with nobody signed in', () => {
  const page = () => render(<PracticeReviewView read={{ state: 'signed_out' }} notes={{ state: 'signed_out' }} open={null} onRetry={() => {}} now={NOW} />);
  afterEach(() => vi.unstubAllEnvs());

  it('asks a visitor to sign in', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.supabase.co');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon-key');
    page();
    expect(text()).toContain('Pretend money · signed out');
    expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/auth/login');
  });

  it('never says signed out on a copy of Lyra with no accounts', () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', '');
    page();
    expect(text()).toContain('A review needs an account, and this copy of Lyra has none.');
    expect(text()).not.toContain('signed out');
    expect(screen.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });
});
