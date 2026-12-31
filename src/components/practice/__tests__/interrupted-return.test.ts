// @vitest-environment jsdom
/** A lost response remains the same pending buy when the reader returns. */
import { afterEach, expect, it } from 'vitest';
import { forgetBuy, keepBuy, unansweredBuy, untilSettled } from '../unanswered-buy';

const buy = { id: 'attempt-1', symbol: 'HLBN', quantity: 3, token: 'fixed-token', settledAt: 0 };
afterEach(() => {
  forgetBuy(buy.symbol);
  sessionStorage.clear();
});

it('keeps the original attempt and token when a response is lost', async () => {
  keepBuy(buy, Promise.resolve(false));
  await untilSettled(buy);
  expect(unansweredBuy(buy.symbol)).toEqual(buy);
  expect(JSON.parse(sessionStorage.getItem('lyra.practice.unanswered') ?? '{}')[buy.symbol]).toEqual(buy);
  // Reopening must reconcile this attempt before offering another; it cannot make a second token.
  expect(unansweredBuy(buy.symbol)?.token).toBe('fixed-token');
});

it('only forgets the attempt when its end is known', async () => {
  keepBuy(buy, Promise.resolve(false));
  await untilSettled(buy);
  expect(unansweredBuy(buy.symbol)).toEqual(buy);
  forgetBuy(buy.symbol);
  expect(unansweredBuy(buy.symbol)).toBeNull();
});
