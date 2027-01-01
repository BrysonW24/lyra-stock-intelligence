/**
 * The buys that wait for the market to open on a site with no accounts (practice-next-open-v3.html). They are in the
 * book the reader's own browser sent (device-book.ts), beside the trades, and nowhere else. This keeps the lines; what
 * becomes of one is worked out by the rules a signed-in reader's is (practice-orders.ts). Server only.
 */
import { deviceBook, type DeviceBook } from './device-book';
import type { OpenRow } from './paper-account-repo';
import { OPEN_TICKET } from './placed-buy';

export type DeviceOrder = NonNullable<DeviceBook['orders']>[number];

/** Of those that are over, how many stay for their own screen. The trades they made stay with the other trades. */
const MOST_OVER = 10;

/** As the rules read an order. Nothing in the book is sealed: it is all the reader's own. */
export const deviceRowOf = ({ id, symbol, quantity, status, filled_at, created_at, price, priceDay, short }: DeviceOrder): OpenRow => ({
  id, symbol, quantity, status, filled_at, created_at, reason_code: OPEN_TICKET, sells: null, opens: true, limit_price: null,
  placed: { price, priceDay, idea: null, reading: '', seal: '', ...(short ? { short } : {}) },
});

export const deviceOrders = (): DeviceOrder[] => deviceBook()?.orders ?? [];
export const deviceOrder = (id: string): DeviceOrder | null => deviceOrders().find((order) => order.id === id) ?? null;
/** Oldest first, as they were placed. */
export const waitingOnDevice = (): OpenRow[] => deviceOrders().filter((order) => order.status === 'open').map(deviceRowOf);

/** `orderChanges` goes up each time, so the browser can tell that the book has moved on. */
function keep(book: DeviceBook, orders: DeviceOrder[]): void {
  const over = orders.filter((order) => order.status !== 'open');
  const gone = new Set(over.slice(0, Math.max(0, over.length - MOST_OVER)));
  book.orders = orders.filter((order) => !gone.has(order));
  book.orderChanges = (book.orderChanges ?? 0) + 1;
}

export function addDeviceOrder(order: DeviceOrder): void {
  const book = deviceBook();
  if (!book) throw new Error('A practice buy needs the book it is kept in.');
  keep(book, [...(book.orders ?? []), order]);
}

/** Ends one that is waiting. False: it is not. */
export function endDeviceOrder(id: string, end: Partial<DeviceOrder> & Pick<DeviceOrder, 'status'>): boolean {
  const book = deviceBook();
  const order = deviceOrder(id);
  if (!book || order?.status !== 'open') return false;
  keep(book, [...deviceOrders().filter((one) => one !== order), { ...order, ...end }]);
  return true;
}
