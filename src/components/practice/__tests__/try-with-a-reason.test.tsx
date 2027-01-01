// @vitest-environment jsdom
/** The three questions in "Try it with pretend money": skipped, answered, kept, and not kept. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TryWithPretendMoney } from '@/components/practice/TryWithPretendMoney';
import type { PaperTryOffer, PaperTrySize } from '@/lib/trading/paper-try';

vi.mock('@/components/track-record/ScoreLabel', () => ({ ScoreLabel: () => null }));

const DAYS = [{ days: 5 as const, on: '2027-01-04' }, { days: 20 as const, on: '2027-01-26' }, { days: 60 as const, on: '2027-03-24' }];
const SIZE = { amount: 1000, shares: 7, cost: 911.19, costOwn: 592.26, currencyCost: 0, cashLeft: 9088.81, accountShare: 9, mostShares: false, token: 'signed' } as unknown as PaperTrySize;
const OFFER = {
  ok: true, id: 'intent_NWR_1798153200000', symbol: 'NWR', company: 'Northwind Robotics', price: 84.1, priceFrom: 'Yahoo Finance', priceDay: '2026-12-23', currency: 'USD', move: { text: '+1.8% today', tone: 'up' },
  reasons: [], risk: { fact: 'It fell 23% in the past year.', from: 'Yahoo Finance' }, account: 'AUD', cash: 10_000, rate: { rate: 1.5385, day: '2026-12-23' }, oneCosts: 134.13, smallest: 1000, sizes: [SIZE], reasonDays: DAYS,
} as unknown as PaperTryOffer;
const BOUGHT = { ok: true, order: { symbol: 'NWR', quantity: 7 }, checks: { index: 'QQQ', days: DAYS } };
const NOTES = '/api/trading/pretend-trades/notes';

let answers: unknown[];
let sent: Array<{ address: string; body: Record<string, unknown> }>;
beforeEach(() => {
  window.sessionStorage.clear();
  answers = [];
  sent = [];
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: { body: string }) => {
    sent.push({ address, body: JSON.parse(init.body) });
    const body = answers.shift();
    if (!body) throw new TypeError('Failed to fetch');
    return { status: 200, json: async () => body };
  }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = async (offer: PaperTryOffer = OFFER) => {
  answers.push(offer);
  render(<TryWithPretendMoney symbol="NWR" cameFrom="stock_page" />);
  fireEvent.click(screen.getByRole('button', { name: 'Try it with pretend money' }));
  const sheet = await screen.findByRole('dialog');
  await waitFor(() => expect(within(sheet).queryByText(/^Reading/)).toBeNull());
};
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const text = () => document.body.textContent ?? '';
const reasonsSent = () => sent.filter(({ address }) => address === NOTES).map(({ body }) => body);

it('is not offered where no reason can be kept', async () => {
  await open({ ...OFFER, reasonDays: undefined });
  expect(text()).not.toContain('Your reason');
});

it('sends nothing more than the buy when the questions are skipped', async () => {
  await open();
  expect(text()).toContain('3 quick questions, or skip them');
  answers.push(BOUGHT);
  press(/^Buy 7/);
  await waitFor(() => expect(text()).toContain('bought with pretend money'));
  expect(sent).toHaveLength(2);
  expect(text()).not.toContain('Your reason');
});

it('answers nothing for the reader, and offers the stop only once one is typed', async () => {
  await open();
  press(/Your reason/);
  expect(screen.queryAllByRole('button', { pressed: true })).toEqual([]);
  expect(screen.queryByRole('button', { name: /^It closes under/ })).toBeNull();
  press('Done');
  fireEvent.change(screen.getByLabelText(/^Stop/), { target: { value: '80' } });
  press(/Your reason/);
  expect(screen.getByRole('button', { name: 'It closes under US$80.00' })).toBeTruthy();
});

describe('once answered', () => {
  const answer = async () => {
    await open();
    press(/Your reason/);
    fireEvent.change(screen.getByLabelText('Why this one?'), { target: { value: 'Far more people are trading it.' } });
    press('It trails the index fund');
    press(/^Day 60/);
    press('Done');
    expect(text()).toContain('3 of 3 answered');
  };
  const GIVEN = { why: 'Far more people are trading it.', wrongIf: 'fund', lookAgainDays: 60 };

  it('keeps the answers after the buy, apart from it, and shows them as written', async () => {
    await answer();
    answers.push(BOUGHT, { ok: true });
    press(/^Buy 7/);
    await waitFor(() => expect(text()).toContain('Your reason, kept as written'));
    expect(sent.map(({ address }) => address)).toEqual(['/api/trading/paper-try', '/api/trading/paper-try', NOTES]);
    expect(JSON.stringify(sent[1]!.body)).not.toContain('Far more people');
    expect(reasonsSent()).toEqual([{ action: 'reason', orderId: OFFER.id, reason: GIVEN }]);
    expect(text()).toContain('It trails the index fund');
  });

  it('sends no reason when nothing was bought', async () => {
    await answer();
    answers.push({ ok: false, reason: 'Nothing was bought.' });
    press(/^Buy 7/);
    await waitFor(() => expect(text()).toContain('Nothing was bought.'));
    expect(reasonsSent()).toEqual([]);
  });

  it('says the trade was kept when the reason was not, and saves the same words again', async () => {
    await answer();
    answers.push(BOUGHT);
    press(/^Buy 7/);
    await waitFor(() => expect(text()).toContain('Your reason was not saved.'));
    expect(text()).toContain('The trade was.');
    expect((screen.getByLabelText('Why this one?') as HTMLTextAreaElement).value).toBe(GIVEN.why);
    answers.push({ ok: true });
    press('Save my reason again');
    await waitFor(() => expect(text()).toContain('Your reason, kept as written'));
    expect(reasonsSent()).toHaveLength(2);
    expect(reasonsSent()[1]).toEqual(reasonsSent()[0]);
    expect(sent.filter(({ body }) => body.action === 'buy')).toHaveLength(1);
  });

  it('shows the words kept first when the first save got through but its answer was lost', async () => {
    await answer();
    answers.push(BOUGHT);
    press(/^Buy 7/);
    await waitFor(() => expect(text()).toContain('Your reason was not saved.'));
    fireEvent.change(screen.getByLabelText('Why this one?'), { target: { value: 'Edited words' } });
    answers.push({ ok: true, kept: { ...GIVEN, wrongWords: null, writtenAt: '2026-12-31T00:00:00Z' } });
    press('Save my reason again');
    await waitFor(() => expect(text()).toContain('Your first words had already been kept, so they stay.'));
    expect(text()).toContain(GIVEN.why);
    expect(text()).not.toContain('Edited words');
  });

  it('can be left out after it fails', async () => {
    await answer();
    answers.push(BOUGHT);
    press(/^Buy 7/);
    await waitFor(() => expect(text()).toContain('Your reason was not saved.'));
    press('Leave it out');
    expect(text()).not.toContain('Your reason was not saved.');
    expect(text()).toContain('bought with pretend money');
  });
});
