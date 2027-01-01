/**
 * Practice on a site with no accounts, through the real routes: the trades are in the book the reader's browser sends,
 * and nothing is carried from one request to the next but that book.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const market = vi.hoisted(() => ({
  rate: 0.65 as number | null,
  /** NWRB's price, and the day it is from. */
  price: 100,
  day: undefined as string | undefined,
  /** Its splits. Null: they cannot be read. */
  splits: [] as Array<{ date: string; factor: number; label: string }> | null,
}));
vi.mock('@/lib/market/corporate-actions', async (real) => ({ ...(await real<object>()), readActions: async () => market.splits && { splits: market.splits, splitsKnown: true } }));
vi.mock('@/lib/retired-symbols', async (real) => ({ ...(await real<object>()), isRetired: async () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, getSessionUser: async () => null }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({ portfolio: [], signals: [{ symbol: 'NWRB', close: market.price, priceDay: market.day }, { symbol: 'NWR.AX', close: 20 }] }),
}));
vi.mock('@/lib/cache', async (real) => ({ ...(await real<object>()), cached: async (_key: string, _for: number, read: () => unknown) => read() }));
vi.mock('@/lib/fx', async (real) => ({
  ...(await real<object>()),
  fxRate: async (from: string, to: string) => (market.rate === null ? null : { from, to, rate: market.rate, session: '2026-12-31' }),
}));

/** What is read here is a trade once it is made, so a buy is made at once. One that waits for the open: device-open-buys.test.ts. */
vi.mock('../open-buys', async (real) => ({ ...(await real<object>()), placeOpenBuy: async () => 'off' }));

import { GET as readAccount, POST as readAccountWith } from '@/app/api/trading/paper-account/route';
import { POST as readAlertsWith } from '@/app/api/trading/notifications/route';
import { POST as typeCommand } from '@/app/api/trading/paper-bot/command/route';
import { POST as pressButton } from '@/app/api/trading/paper-bot/route';
import { DEVICE_BOOK_HEADER } from '@/lib/practice-on-device';
import { resetRateLimits } from '@/lib/ratelimit';
import { deviceBook, withDeviceBook, type DeviceBook } from '../device-book';
import { signClaim } from '../intent-signing';
import { buildPaperOrderIntent } from '../order-intent-builder';
import { closePaperPosition, getPaperAccountSummary, recordPaperFill, type PaperAccountSummary } from '../paper-account-store';

type Answer = Record<string, unknown> & { book?: DeviceBook };
const send = async (post: (request: NextRequest) => Promise<Response>, path: string, body: unknown) => {
  const response = await post(new NextRequest(`http://localhost/api/trading/${path}`, { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, carries: response.headers.get(DEVICE_BOOK_HEADER) !== null, answer: (await response.json()) as Answer };
};
/** An approved order, as the page sends it. */
const buy = (symbol: string, price: number, quantity: number, book?: DeviceBook) => {
  const intent = { ...buildPaperOrderIntent({ userId: 'local', symbol, side: 'buy', quantity, referencePrice: price, signalSnapshot: {}, evidenceRefs: [] }), status: 'approved' as const };
  const token = signClaim({ id: intent.id, symbol, side: 'buy', quantity, owner: 'ip:anon', stage: 'approved', tour: false });
  return send(pressButton, 'paper-bot', { action: 'execute', intent, token, tour: false, ...(book ? { book } : {}) });
};
const account = async (book?: DeviceBook) => (await send(readAccountWith, 'paper-account', { book })).answer as unknown as PaperAccountSummary;

beforeEach(() => {
  Object.assign(market, { rate: 0.65, price: 100, day: undefined, splits: [] });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_URL', '');
});
afterEach(() => void vi.unstubAllEnvs());

describe('a practice trade on a site with no accounts', () => {
  it('is bought at one address, read at another and closed at a third, by its book alone', async () => {
    const bought = await buy('NWRB', 100, 7);
    expect(bought.answer).toMatchObject({ ok: true, status: 'paper_executed' });
    expect(bought.carries).toBe(true);
    const book = bought.answer.book!;

    expect((await account(book)).positions).toMatchObject([{ symbol: 'NWRB', quantity: 7 }]);

    const closed = await send(typeCommand, 'paper-bot/command', { line: 'close NWRB', book });
    expect(closed.answer).toMatchObject({ ok: true, kind: 'closed' });
    const after = await account(closed.answer.book);
    expect(after).toMatchObject({ openPositions: 0, closedTrades: 1, fillCount: 2 });
    // Bought a little over and sold a little under US$100, with a US$3 fee each way.
    expect(after.realisedPnl).toBeLessThan(-6);
    expect(after.equity).toBeCloseTo(after.startingEquity + after.realisedPnl, 2);
  });

  it('is in no request but the ones that carry it', async () => {
    await buy('NWRB', 100, 7);
    expect((await (await readAccount()).json()) as unknown).toMatchObject({ fillCount: 0, positions: [] });
    expect(await account()).toMatchObject({ fillCount: 0, positions: [] });
    expect((await send(typeCommand, 'paper-bot/command', { line: 'close NWRB' })).answer).toMatchObject({ kind: 'no_position' });
    expect((await send(readAlertsWith, 'notifications', { book: (await withDeviceBook(undefined, async () => null))!.book })).answer).toMatchObject({ flags: [], unread: 0 });
    expect(deviceBook()).toBeUndefined();
  });

  it('has its alert in the same book', async () => {
    const { book } = (await buy('NWRB', 100, 7)).answer;
    const alerts = await send(readAlertsWith, 'notifications', { book });
    expect(alerts.answer.flags).toMatchObject([{ kind: 'fill', symbol: 'NWRB' }]);
    const read = await send(readAlertsWith, 'notifications', { book, read: true });
    expect(read.answer).toMatchObject({ ok: true, unread: 0 });
    expect(read.answer.book!.flags).toMatchObject([{ read: true }]);
  });

  it('gives a reader who has traded nothing nothing to keep', async () => {
    expect(await send(readAccountWith, 'paper-account', {})).toMatchObject({ carries: false, status: 200, answer: { currency: 'USD', equity: 5000 } });
  });

  it('is refused, and nothing is kept, when what was sent is not a book', async () => {
    const { book } = (await buy('NWRB', 100, 7)).answer;
    for (const broken of ['text', { ...book, fills: -1 }, { ...book, positions: [{ symbol: '<b>', quantity: 1 }] }]) {
      expect(await send(typeCommand, 'paper-bot/command', { line: 'close NWRB', book: broken })).toMatchObject({ status: 400, carries: false, answer: { ok: false } });
    }
  });

  it('is never told as made when there is no book to keep it in', () => {
    expect(() => recordPaperFill({ symbol: 'NWRB', side: 'buy', quantity: 1, fillPrice: 100, simulatedFee: 3 })).toThrow();
  });
});

it('a book sent to a site with accounts is not looked at', async () => {
  const { book } = (await buy('NWRB', 100, 7)).answer;
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://accounts.example');
  const read = await send(readAccountWith, 'paper-account', { book });
  expect(read.carries).toBe(false);
  expect(read.answer.positions ?? []).toEqual([]);
});

describe('the worth of a practice account on a site with no accounts', () => {
  it('names its currency, and counts a share in another one at the rate', async () => {
    const first = (await buy('NWRB', 100, 10)).answer.book!;
    const both = await account((await buy('NWR.AX', 20, 50, first)).answer.book);
    const asx = both.positions.find((position) => position.symbol === 'NWR.AX')!;
    expect(both.currency).toBe('USD');
    expect(asx).toMatchObject({ currency: 'AUD', currentPrice: 20, marketValue: 650 });
    expect(both.marketValue).toBeCloseTo(1000 + 650, 2);
    expect(both.rates).toMatchObject([{ from: 'AUD', to: 'USD', rate: 0.65 }]);
    expect(both.notCounted).toBeUndefined();
    // Changing the money costs something each way, and only for the share that needs it.
    expect(asx.saleCurrencyCost).toBeGreaterThan(0);
    expect(asx.totalFees).toBeGreaterThan(3);
    expect(both.positions.find((position) => position.symbol === 'NWRB')!.totalFees).toBe(3);
  });

  it('leaves a share out of every total, and says which, when there is no rate', async () => {
    const first = (await buy('NWRB', 100, 10)).answer.book!;
    const { book } = (await buy('NWR.AX', 20, 50, first)).answer;
    market.rate = null;
    const read = await account(book);
    expect(read.notCounted).toEqual(['NWR.AX']);
    expect(read.marketValue).toBeCloseTo(1000, 2);
    expect(read.positions.find((position) => position.symbol === 'NWR.AX')).toMatchObject({ notCounted: true });
  });

  it('counts every sale, however many there are', async () => {
    const { answer, book } = (await withDeviceBook(undefined, async () => {
      for (let n = 0; n < 310; n += 1) {
        recordPaperFill({ symbol: 'NWRB', side: 'buy', quantity: 1, fillPrice: 100, simulatedFee: 0 });
        closePaperPosition('NWRB', n < 10 ? 90 : 101, 0);
      }
      return getPaperAccountSummary();
    }))!;
    expect(answer).toMatchObject({ closedTrades: 310, wins: 300, losses: 10, realisedPnl: 200, equity: 5200 });
    // The book it leaves can be read again, and is well inside what a request may carry.
    expect(await account(book)).toMatchObject({ closedTrades: 310, realisedPnl: 200 });
  });
});

describe('a share that splits after a practice buy on a site with no accounts', () => {
  const TEN_FOR_ONE = { date: '2027-02-01', factor: 10, label: '10 for 1' };
  const close = async (book: DeviceBook) => (await send(typeCommand, 'paper-bot/command', { line: 'close NWRB', book })).answer;
  let orders = 0;
  /** An order's id is made from the clock and is used once, so no two are made in the same second. */
  const on = (day: string) => {
    vi.setSystemTime(Date.parse(`${day}T17:00:00Z`) + 1000 * ++orders);
    // The tries counted so far were at another time.
    resetRateLimits();
  };
  beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterEach(() => void vi.useRealTimers());
  /** 7 bought at about US$100, then a 10 for 1 split, and a price of US$12. */
  const afterSplit = async () => {
    on('2026-12-30');
    market.day = '2026-12-30';
    const book = (await buy('NWRB', 100, 7)).answer.book!;
    on('2027-02-10');
    Object.assign(market, { day: '2027-02-10', price: 12, splits: [TEN_FOR_ONE] });
    return book;
  };

  it('is a gain of a fifth and not a loss of 88%', async () => {
    const read = await account(await afterSplit());
    expect(read.positions).toMatchObject([{ symbol: 'NWRB', quantity: 70, currentPrice: 12, marketValue: 840 }]);
    expect(read.positions[0]!.avgEntryPrice).toBeCloseTo(10, 1);
    expect(read.positions[0]!.unrealisedPnlPct).toBeGreaterThan(18);
    expect(read.positions[0]).not.toHaveProperty('buys');
  });

  it('keeps the true result when it is sold', async () => {
    const answer = await close(await afterSplit());
    expect(answer).toMatchObject({ ok: true, kind: 'closed' });
    expect(answer.book!.closed).toMatchObject([{ quantity: 70, entryPrice: 10.01 }]);
    expect((await account(answer.book)).realisedPnl).toBeGreaterThan(125);
  });

  it('counts only the buy from before it when more is bought after', async () => {
    const both = (await buy('NWRB', 12, 30, await afterSplit())).answer.book!;
    const [held] = (await account(both)).positions;
    expect(held!.quantity).toBe(100);
    // 70 at about US$10 and 30 at about US$12.
    expect(held!.avgEntryPrice).toBeCloseTo(10.6, 1);
  });

  it('says so, and sells nothing, when its splits cannot be read', async () => {
    const book = await afterSplit();
    market.splits = null;
    const read = await account(book);
    expect(read.positions).toMatchObject([{ quantity: 7, splitsUnread: true, priceMissing: true }]);
    expect(read.equityCurve).toEqual([read.startingEquity]);
    const answer = await close(book);
    expect(answer).toMatchObject({ ok: false, lines: ['Nothing was sold because Lyra could not read whether this share has split, so try again.'] });
    expect(answer.book).toBeUndefined();
  });

  it('is counted for a book kept before each buy was, from the day it was opened', async () => {
    const { positions: [{ buys: _kept, ...position }], ...rest } = (await afterSplit()) as DeviceBook & { positions: [DeviceBook['positions'][number]] };
    const old = { ...rest, positions: [{ ...position, openedAt: '2026-12-30T16:00:00.000Z' }] };
    expect((await account(old)).positions).toMatchObject([{ quantity: 70, currentPrice: 12 }]);
  });

  it('keeps buys at a price from one day as one, so a book stays small', async () => {
    on('2026-12-30');
    market.day = '2026-12-30';
    const first = (await buy('NWRB', 100, 1)).answer.book!;
    const { book } = (await buy('NWRB', 100, 2, first)).answer;
    expect(book!.positions).toMatchObject([{ quantity: 3, buys: [{ quantity: 3, priceDay: '2026-12-30' }] }]);
  });
});
