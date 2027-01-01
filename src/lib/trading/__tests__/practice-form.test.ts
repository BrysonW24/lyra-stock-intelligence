/** How many shares the practice form opens on when a link names a company. The money and risk checks here are the real ones. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';

const account = vi.hoisted(() => ({ read: async (): Promise<unknown> => null }));
vi.mock('../paper-account-repo', async (original) => ({ ...(await original<object>()), getPaperAccountSummaryAuthAware: () => account.read() }));

import { practiceFormStart } from '../practice-form';

const NAME = demoDashboardData.signals[0].symbol;
const at = (close: number) => [{ ...demoDashboardData.signals[0], close }];
const withCash = (cash: number, more: object = {}) => {
  account.read = async () => ({ positions: [], startingEquity: cash, equity: cash, currency: 'USD', totalInvested: 0, marketValue: 0, realisedPnl: 0, unrealisedPnl: 0, ...more });
};
const opensOn = (close: number, params: Record<string, string> = {}) => practiceFormStart({ symbol: NAME, ...params }, at(close));

beforeEach(() => withCash(5_000));
afterEach(() => void vi.useRealTimers());

describe('the shares the practice form opens on', () => {
  it.each([
    [20, 10], // 100 would fit: never more than 10
    [499, 10],
    [500, 9], // ten cost US$5,000 before the fee
    [640, 7],
    [2_400, 2],
    [4_900, 1],
  ])('at US$%s a share with US$5,000 it opens on %s', async (price, quantity) => {
    expect(await opensOn(price)).toEqual({ symbol: NAME, quantity, cameFrom: 'message' });
  });

  it('counts the fee and the price it would fill at: a share worth all the cash does not fit', async () => {
    expect(await opensOn(5_000)).toMatchObject({ quantity: 1, noneFit: 'It costs US$5,010.01 with the fee, and you have US$5,000.00.' });
  });

  it('leaves out the cash a waiting order keeps back', async () => {
    withCash(5_000, { setAside: 4_000, waiting: [] });
    expect(await opensOn(300)).toMatchObject({ quantity: 3 });
  });

  it('keeps inside the limit for one order, and says so when one share is over it', async () => {
    withCash(1_000_000);
    expect(await opensOn(6_000)).toMatchObject({ quantity: 4 });
    expect(await opensOn(30_000)).toMatchObject({ quantity: 1, noneFit: expect.stringContaining('the limit for one order is US$25,000') });
  });

  it('opens on the number a link gives', async () => {
    expect(await opensOn(640, { quantity: '15' })).toEqual({ symbol: NAME, quantity: 15, cameFrom: 'small_caps' });
  });

  it("says Ask for Ask's link, with its shares or without", async () => {
    expect(await opensOn(640, { quantity: '5', from: 'ask' })).toEqual({ symbol: NAME, quantity: 5, fromAsk: true, cameFrom: 'ask' });
    expect(await opensOn(640, { from: 'ask' })).toEqual({ symbol: NAME, quantity: 7, fromAsk: true, cameFrom: 'ask' });
    expect(await opensOn(640, { quantity: '5', from: 'radar' })).toEqual({ symbol: NAME, quantity: 5, cameFrom: 'small_caps' });
  });

  it('opens on 10, as before, when there is nothing to work it out on', async () => {
    expect(await opensOn(0)).toEqual({ symbol: NAME, quantity: 10, cameFrom: 'message' });
    expect(await practiceFormStart({ symbol: 'ZZZZ' }, at(640))).toEqual({ symbol: 'ZZZZ', quantity: 10, cameFrom: 'message' });
    account.read = async () => null;
    expect(await opensOn(640)).toMatchObject({ quantity: 10 });
    // Nothing can be bought of a share that is shorted, or of any once the cash is below nought. The form's own check says so.
    withCash(5_000, { shorts: [{ symbol: NAME }] });
    expect(await opensOn(640)).toEqual({ symbol: NAME, quantity: 10, cameFrom: 'message' });
    withCash(5_000, { belowNought: -10 });
    expect(await opensOn(640)).toEqual({ symbol: NAME, quantity: 10, cameFrom: 'message' });
    account.read = async () => { throw new Error('the read broke'); };
    expect(await opensOn(640)).toMatchObject({ quantity: 10 });
  });

  it('never works a count out from an example price', async () => {
    const example = (close: number) => practiceFormStart({ symbol: NAME }, [{ ...at(close)[0], sample: true }]);
    expect(await example(640)).toEqual({ symbol: NAME, quantity: 10, cameFrom: 'message' });
    expect(await example(5_000)).toEqual({ symbol: NAME, quantity: 10, cameFrom: 'message' });
  });

  it('does not hold the page for an account that never answers', async () => {
    vi.useFakeTimers();
    account.read = () => new Promise(() => {});
    const opened = opensOn(640);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(await opened).toMatchObject({ quantity: 10 });
  });

  it('is nothing at all with no company in the address', async () => {
    expect(await practiceFormStart({ quantity: '5' }, at(640))).toBeNull();
  });
});
