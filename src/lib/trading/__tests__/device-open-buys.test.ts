/**
 * A practice buy on a site with no accounts waits for the market to open, through the real routes. It is in the book the
 * reader's browser sends, and nothing is carried from one request to the next but that book.
 */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { DayBar } from '@/lib/market/day-bars';

const market = vi.hoisted(() => ({ days: [] as DayBar[], status: 'read' as 'read' | 'unread', splits: [] as Array<{ date: string; factor: number; label: string }> }));
vi.mock('@/lib/market/corporate-actions', async (real) => ({ ...(await real<object>()), readActions: async () => ({ splits: market.splits, splitsKnown: true }) }));
vi.mock('@/lib/market/day-bars', async (real) => ({
  ...(await real<object>()),
  readDayBars: async () => (market.status === 'read' ? { status: 'read', days: market.days, lastDayFinished: true, currency: 'USD', firstTraded: null, from: '', daysWithoutRange: 0 } : { status: 'unread' }),
}));
vi.mock('@/lib/retired-symbols', async (real) => ({ ...(await real<object>()), isRetired: async () => false }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null, getSessionUser: async () => null }));
vi.mock('@/lib/data', () => ({ getDashboardData: async () => ({ portfolio: [], signals: [{ symbol: 'NWRB', companyName: 'Northwind', close: 100, priceDay: '2026-12-31' }] }) }));
vi.mock('@/lib/cache', async (real) => ({ ...(await real<object>()), cached: async (_key: string, _for: number, read: () => unknown) => read() }));

import { POST as readAccountWith } from '@/app/api/trading/paper-account/route';
import { POST as pressButton } from '@/app/api/trading/paper-bot/route';
import { POST as askOrder } from '@/app/api/trading/practice-orders/route';
import { resetRateLimits } from '@/lib/ratelimit';
import type { DeviceBook } from '../device-book';
import { signClaim } from '../intent-signing';
import { buildPaperOrderIntent } from '../order-intent-builder';
import type { PaperAccountSummary } from '../paper-account-store';
import type { PracticeOpenView } from '../practice-orders';

type Answer = Record<string, unknown> & { book?: DeviceBook };
const send = async (post: (request: NextRequest) => Promise<Response>, path: string, body: unknown) => {
  const response = await post(new NextRequest(`http://localhost/api/trading/${path}`, { method: 'POST', body: JSON.stringify(body) }));
  return { status: response.status, answer: (await response.json()) as Answer };
};
const press = async (quantity: number, book?: DeviceBook) => {
  const intent = { ...buildPaperOrderIntent({ userId: 'local', symbol: 'NWRB', side: 'buy', quantity, referencePrice: 100, signalSnapshot: { priceDay: '2026-12-31', score: 68 }, evidenceRefs: [] }), status: 'approved' as const };
  const token = signClaim({ id: intent.id, symbol: 'NWRB', side: 'buy', quantity, owner: 'ip:anon', stage: 'approved', tour: false });
  return (await send(pressButton, 'paper-bot', { action: 'execute', intent, token, tour: false, ...(book ? { book } : {}) })).answer;
};
const account = async (book: DeviceBook) => {
  const { answer } = await send(readAccountWith, 'paper-account', { book });
  return { read: answer as unknown as PaperAccountSummary, book: answer.book ?? book };
};
const ask = async (action: 'view' | 'cancel', id: string, book: DeviceBook) => {
  const { status, answer } = await send(askOrder, 'practice-orders', { action, id, book });
  return { status, order: answer.order as PracticeOpenView, book: answer.book ?? book };
};
const day = (date: string, open: number): DayBar => ({ date, close: open, range: { open, high: open + 2, low: open - 2 }, sharesTraded: 1 });
const at = (instant: string) => {
  vi.setSystemTime(new Date(instant));
  resetRateLimits();
};

/** 2pm in Sydney on New Year's Day: New York is shut, and opens on Monday 4 January. */
const PRESSED = '2027-01-01T03:00:00Z';
const OPENS = '2027-01-04T14:30:00.000Z';
const AFTER = '2027-01-04T15:00:00Z';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  at(PRESSED);
  Object.assign(market, { days: [day('2026-12-31', 100)], status: 'read', splits: [] });
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', '');
  vi.stubEnv('SUPABASE_URL', '');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});
/** Monday has opened at US$104. */
const opened = (open = 104) => {
  at(AFTER);
  market.days = [day('2026-12-31', 100), day('2027-01-04', open)];
};

it('is not bought while the market is shut, and its money is set aside', async () => {
  const pressed = await press(7);
  expect(pressed).toMatchObject({ ok: true, status: 'waits_for_open' });
  const { read } = await account(pressed.book!);
  expect(read).toMatchObject({ fillCount: 0, positions: [], equity: 5000, buysWait: true });
  expect(read.waiting).toMatchObject([{ symbol: 'NWRB', company: 'Northwind', quantity: 7, opens: { at: OPENS } }]);
  // 7 at US$100.10, and the US$3 fee.
  expect(read.setAside).toBeCloseTo(703.7, 2);
});

it('is bought once, at the opening price and not the one that had gone', async () => {
  const { book } = await press(7);
  opened();
  const first = await account(book!);
  expect(first.read).toMatchObject({ fillCount: 1, finished: [{ symbol: 'NWRB', end: 'filled', opens: true }] });
  expect(first.read.waiting).toBeUndefined();
  expect(first.read.positions).toMatchObject([{ symbol: 'NWRB', quantity: 7, openedAt: OPENS }]);
  expect(first.read.positions[0]!.avgEntryPrice).toBeCloseTo(104.1, 1);
  expect((await account(first.book)).read).toMatchObject({ fillCount: 1, positions: [{ quantity: 7 }] });

  const { order } = await ask('view', book!.orders![0]!.id, first.book);
  expect(order).toMatchObject({ pressed: 100, score: 68, outcome: { state: 'filled', at: OPENS, costs: 3 } });
});

it('waits on when its opening price cannot be read, and says so', async () => {
  const { book } = await press(7);
  opened();
  market.status = 'unread';
  expect((await account(book!)).read).toMatchObject({ fillCount: 0, waiting: [{ notChecked: true }] });
});

it('can be cancelled before the open, and is then never bought', async () => {
  const { book } = await press(7);
  const cancelled = await ask('cancel', book!.orders![0]!.id, book!);
  expect(cancelled.order.outcome).toEqual({ state: 'cancelled' });
  opened();
  const { read } = await account(cancelled.book);
  expect(read).toMatchObject({ fillCount: 0, positions: [] });
  expect(read.setAside).toBeUndefined();
});

it('stays bought when it is cancelled after the open', async () => {
  const { book } = await press(7);
  opened();
  const late = await ask('cancel', book!.orders![0]!.id, book!);
  expect(late.order.outcome).toMatchObject({ state: 'filled' });
  expect(late.book.positions).toMatchObject([{ quantity: 7 }]);
});

it('is not bought when the open costs more than the practice cash, and says by how much', async () => {
  const { book } = await press(45);
  opened(130);
  const after = await account(book!);
  expect(after.read).toMatchObject({ fillCount: 0, positions: [], finished: [{ end: 'short' }] });
  const { order } = await ask('view', book!.orders![0]!.id, after.book);
  expect(order.outcome).toMatchObject({ state: 'short', by: { cash: 5000, currency: 'USD' } });
});

it('cannot spend money another buy has set aside', async () => {
  const { book } = await press(30);
  at('2027-01-01T03:01:00Z');
  expect(await press(30, book)).toMatchObject({ ok: false });
});

it('moves the book on, so another tab never writes over it', async () => {
  const { book } = await press(7);
  expect(book).toMatchObject({ fills: 0, orderChanges: 1 });
  expect((await ask('cancel', book!.orders![0]!.id, book!)).book.orderChanges).toBe(2);
});

it('says an order that is not in the book is not there', async () => {
  const { book } = await press(7);
  expect((await ask('view', '00000000-0000-4000-8000-000000000000', book!)).status).toBe(404);
});
