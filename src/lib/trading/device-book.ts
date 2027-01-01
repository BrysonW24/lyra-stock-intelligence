/**
 * The pretend book of a reader on a site with no accounts. It is kept in their own browser, sent with each practice
 * request, worked on for that request alone and sent back. The server keeps none of it, so a trade bought through one
 * address can be closed through another, whichever server answers. Server only: the browser's half is src/lib/practice-on-device.ts.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { DEVICE_BOOK_HEADER } from '@/lib/practice-on-device';
import { siteHasAccounts } from './site-accounts';

/** The currency this account is kept in. A share in another one is counted at a dated rate. */
export const DEVICE_CURRENCY = 'USD';

/** The most a stored book may be, in characters. A few hundred trades come to about a quarter of it. */
const MOST_CHARS = 200_000;
/** What a practice request may be: an ordinary one, and on a site with no accounts the book as well. */
export const practiceRequestLimit = () => 32_768 + (siteHasAccounts() ? 0 : MOST_CHARS);

const symbol = z.string().regex(/^[A-Z0-9.^=-]{1,20}$/);
const amount = z.number().min(0).max(1e12);
const result = z.number().min(-1e12).max(1e12);
const when = z.string().max(40);

/** A buy that waits for the market to open, or lately did. Its words are those of a signed-in reader's order (paper_orders). */
const orderShape = z.object({
  id: z.string().uuid(),
  symbol,
  quantity: amount.positive(),
  status: z.enum(['open', 'filled', 'ended', 'cancelled']),
  filled_at: when.nullable(),
  created_at: z.string().datetime(),
  /** The share's price when Buy was pressed, in its own currency, the day it was from, and Lyra's score then. */
  price: amount.positive(),
  priceDay: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  score: z.number().nullable(),
  /** When it came to an end. */
  over_at: when.optional(),
  /** What it bought, in the shares and the price of that day. `fees` holds any currency cost as well. */
  bought: z.object({ price: amount, quantity: amount, fees: amount }).optional(),
  /** What it would have cost, where the practice cash did not cover it. */
  short: z.object({ price: amount, cost: amount, cash: result, currency: z.string().max(3) }).optional(),
});

const bookShape = z.object({
  positions: z.array(z.object({
    symbol, quantity: amount, avgEntryPrice: amount, totalFees: amount, openedAt: when,
    /** Each buy still held, with the day its price is from, so a later share split can be counted. Absent in a book from before 1 Jan 2027. */
    buys: z.array(z.object({ quantity: amount, price: amount, at: when, priceDay: z.string().max(10).optional() })).optional(),
  })),
  /** Newest first. */
  closed: z.array(z.object({ symbol, quantity: amount, entryPrice: amount, exitPrice: amount, realisedPnl: result, openedAt: when, closedAt: when })),
  /** What each older sale made, in the share's own currency, once there are too many to keep whole. */
  older: z.array(z.object({ symbol, realisedPnl: result })),
  /** How many buys and sales were made. It only goes up, so it also says whether a book has moved on. */
  fills: z.number().int().min(0),
  /** Buys that wait for the market to open, and the last few that are over. Absent in a book from before 1 Jan 2027. */
  orders: z.array(orderShape).max(60).optional(),
  /** How many times one was placed or came to an end. It only goes up, as `fills` does. */
  orderChanges: z.number().int().min(0).optional(),
  /** Newest first. */
  line: z.array(z.object({ t: when, equity: result })),
  /** Newest first. */
  flags: z.array(z.object({
    id: z.string().max(60),
    kind: z.enum(['approval_pending', 'fill', 'position_move', 'risk_blocked', 'info']),
    severity: z.enum(['action', 'good', 'warn', 'info']),
    message: z.string().max(500),
    symbol: z.string().max(20).optional(),
    createdAt: when,
    read: z.boolean(),
  })),
  /** The last 5% step each share was flagged at, so one that stays there is not flagged again. */
  moves: z.record(z.string().max(20), z.number()),
});
export type DeviceBook = z.infer<typeof bookShape>;

const emptyBook = (): DeviceBook => ({ positions: [], closed: [], older: [], fills: 0, line: [], flags: [], moves: {} });

const current = new AsyncLocalStorage<DeviceBook>();

/** The book of the request being answered. Undefined outside one, and on a site with accounts. */
export const deviceBook = (): DeviceBook | undefined => current.getStore();

/** Does the work on the book that was sent, or on an empty one when none was. Null when what was sent is not a book. */
export async function withDeviceBook<T>(sent: unknown, work: () => Promise<T>): Promise<{ answer: T; book: DeviceBook; changed: boolean } | null> {
  const read = sent === undefined ? { success: true as const, data: emptyBook() } : bookShape.safeParse(sent);
  if (!read.success) return null;
  const book = read.data;
  const before = JSON.stringify(book);
  const answer = await current.run(book, work);
  return { answer, book, changed: JSON.stringify(book) !== before };
}

/**
 * Answers a practice request. On a site with accounts that is the work alone, and a book sent there is not looked at.
 * With none, the work is done on the reader's own book, which goes back with the answer when it changed.
 */
export async function answerWithBook(sent: unknown, work: () => Promise<NextResponse>): Promise<NextResponse> {
  if (siteHasAccounts()) return work();
  const done = await withDeviceBook(sent, work);
  if (!done) return NextResponse.json({ ok: false, reason: 'Lyra could not read the practice trades kept on this device.' }, { status: 400 });
  if (!done.changed) return done.answer;
  const headers = new Headers(done.answer.headers);
  headers.delete('content-length');
  headers.set(DEVICE_BOOK_HEADER, '1');
  return NextResponse.json({ ...((await done.answer.json()) as object), book: done.book }, { status: done.answer.status, headers });
}
