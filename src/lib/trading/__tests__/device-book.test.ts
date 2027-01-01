/**
 * Practice on a site with no accounts, through the real routes: the trades are in the book the reader's browser sends,
 * and nothing is carried from one request to the next but that book.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const market = vi.hoisted(() => ({ rate: 0.65 as number | null }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, getSessionUser: async () => null }));
vi.mock('@/lib/data', () => ({
  getDashboardData: async () => ({ portfolio: [], signals: [{ symbol: 'NWRB', close: 100 }, { symbol: 'NWR.AX', close: 20 }] }),
}));
vi.mock('@/lib/cache', async (real) => ({ ...(await real<object>()), cached: async (_key: string, _for: number, read: () => unknown) => read() }));
vi.mock('@/lib/fx', async (real) => ({
  ...(await real<object>()),
  fxRate: async (from: string, to: string) => (market.rate === null ? null : { from, to, rate: market.rate, session: '2026-12-31' }),
}));

import { GET as readAccount, POST as readAccountWith } from '@/app/api/trading/paper-account/route';
import { POST as readAlertsWith } from '@/app/api/trading/notifications/route';
import { POST as typeCommand } from '@/app/api/trading/paper-bot/command/route';
import { POST as pressButton } from '@/app/api/trading/paper-bot/route';
import { DEVICE_BOOK_HEADER } from '@/lib/practice-on-device';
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
  market.rate = 0.65;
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
