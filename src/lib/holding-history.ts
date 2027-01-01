/**
 * The history of a holding (holding-history-v3.html), worked out from the kept record: each purchase an account saved
 * and each change to one, before and after (`holding_changes`, migration 175). The record says what changed and never
 * why, so nothing here calls a smaller number of shares a sale.
 */
import { formatShares, formatSharePrice } from '@/lib/format';
import { localDayIso, noYear, writtenDay } from '@/lib/local-day';
import { currencyWords } from '@/lib/money-named';
import { tradeCurrency } from '@/lib/symbols';

/** The day the record was switched on. What was written over before it was never kept. */
export const KEPT_FROM = '2027-01-01';

export type ChangeKind = 'added' | 'changed' | 'closed' | 'reopened' | 'removed';
const KINDS: readonly string[] = ['added', 'changed', 'closed', 'reopened', 'removed'];

/** What was bought, as it stood. Null is a figure nobody saved. */
export interface Lot {
  symbol: string;
  shares: number | null;
  price: number | null;
  fee: number | null;
  day: string | null;
  currency: string | null;
  held: boolean;
}
export interface HoldingChange {
  id: number;
  /** The purchase it is about. Several purchases can be of one company. */
  lot: string;
  kind: ChangeKind;
  before: Lot | null;
  after: Lot | null;
  /** When it was saved. */
  at: string;
}
/** A purchase held now, for one saved before the record began and never changed since. */
export interface HeldLot { lot: string; symbol: string; shares: number | null }
export interface HoldingHistory { changes: HoldingChange[]; held: HeldLot[] }

const number = (value: unknown): number | null => {
  const read = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(read) ? read : null;
};
const words = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value.trim() : null);

function lotOf(raw: unknown): Lot | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const symbol = words(row.symbol);
  if (!symbol) return null;
  return {
    symbol: symbol.toUpperCase(),
    shares: number(row.quantity),
    price: number(row.average_buy_price),
    fee: number(row.brokerage_fee),
    day: words(row.purchase_date)?.slice(0, 10) ?? null,
    currency: words(row.currency),
    held: row.is_active === true,
  };
}

/** One kept row. Null when it cannot be read, and then the whole history is not read: a missing change is never passed over. */
export function changeOf(row: Record<string, unknown>): HoldingChange | null {
  const [id, lot, at] = [number(row.id), words(row.position_id), words(row.changed_at)];
  const [before, after] = [lotOf(row.before), lotOf(row.after)];
  if (id === null || !lot || !at || Number.isNaN(Date.parse(at)) || typeof row.what !== 'string' || !KINDS.includes(row.what) || (!before && !after)) return null;
  return { id, lot, kind: row.what as ChangeKind, before, after, at };
}

const KIND_WORD: Record<ChangeKind, string> = { added: 'Added', changed: 'Changed', closed: 'Closed', reopened: 'Opened again', removed: 'Removed' };
export const kindWord = (change: HoldingChange) => KIND_WORD[change.kind];

/** The day it was saved, in Sydney. */
export const savedDay = (change: HoldingChange) => localDayIso(new Date(change.at));
/** "17 Mar 2027, 9:14am Sydney". */
export function savedWhen(change: HoldingChange): string {
  const time = new Date(change.at).toLocaleTimeString('en-AU', { timeZone: 'Australia/Sydney', hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, '').toLowerCase();
  return `${writtenDay(savedDay(change))}, ${time} Sydney`;
}
/** "20 May", with its year once that is not this one. */
export const shortDay = (day: string, today: string) => (day.slice(0, 4) === today.slice(0, 4) ? noYear(day) : writtenDay(day));

/** The name an entry goes by: what it was saved as last. */
export const symbolOf = (change: HoldingChange) => (change.after ?? change.before!).symbol;
const isOf = (change: HoldingChange, symbol: string) => change.before?.symbol === symbol || change.after?.symbol === symbol;

const NOT_SAVED = 'Not saved';
const sharesWords = (count: number) => `${formatShares(count)} ${count === 1 ? 'share' : 'shares'}`;
const moneyOf = (value: number | null, lot: Lot) => (value === null ? NOT_SAVED : formatSharePrice(value, tradeCurrency(lot.symbol, lot.currency ?? undefined)));

export interface Field {
  name: string;
  /** Null on the side that was not there: nothing came before an added purchase. */
  before: string | null;
  after: string | null;
  changed: boolean;
}

const FIELDS: Array<{ name: string; raw: (lot: Lot) => unknown; say: (lot: Lot) => string }> = [
  { name: 'Shares', raw: (lot) => lot.shares, say: (lot) => (lot.shares === null ? NOT_SAVED : formatShares(lot.shares)) },
  { name: 'Price paid', raw: (lot) => lot.price, say: (lot) => moneyOf(lot.price, lot) },
  { name: 'Fee', raw: (lot) => lot.fee, say: (lot) => moneyOf(lot.fee, lot) },
  { name: 'Day bought', raw: (lot) => lot.day, say: (lot) => (lot.day ? writtenDay(lot.day) : 'No day') },
  { name: 'Currency', raw: (lot) => lot.currency, say: (lot) => (lot.currency ? (currencyWords(lot.currency) ?? lot.currency).replace(/ \(.*\)$/, '') : NOT_SAVED) },
];
const TICKER = { name: 'Ticker', raw: (lot: Lot) => lot.symbol, say: (lot: Lot) => lot.symbol };

/** Each thing kept about a purchase, before and after. The ticker is listed only when it is what changed. */
export function fieldsOf({ before, after }: HoldingChange): Field[] {
  const every = before && after && before.symbol !== after.symbol ? [TICKER, ...FIELDS] : FIELDS;
  return every.map(({ name, raw, say }) => ({
    name,
    before: before && say(before),
    after: after && say(after),
    changed: Boolean(before && after) && raw(before!) !== raw(after!),
  }));
}

/** An entry in a list: "10 to 6 shares", "12 shares at US$128.00", "Price paid, US$44.10 to US$41.40". */
export function entryWords(change: HoldingChange): string {
  const { kind, before, after } = change;
  if (kind === 'changed' && before && after) {
    const changed = fieldsOf(change).filter((field) => field.changed);
    const [first, ...more] = changed;
    if (!first) return 'Saved again';
    const others = more.length ? `, and ${more.length} more` : '';
    if (before.shares !== after.shares && before.shares !== null && after.shares !== null) {
      const rest = changed.length > 1 ? `, and ${changed.length - 1} more` : '';
      return `${formatShares(before.shares)} to ${sharesWords(after.shares)}${rest}`;
    }
    return `${first.name}, ${first.before} to ${first.after}${others}`;
  }
  const lot = kind === 'closed' || kind === 'removed' ? (before ?? after)! : (after ?? before)!;
  if (lot.shares === null) return 'No share count saved';
  return lot.price === null ? sharesWords(lot.shares) : `${sharesWords(lot.shares)} at ${moneyOf(lot.price, lot)}`;
}

export interface SharesStep { day: string; total: number; mark: 'added' | 'changed' }
export interface SharesLine {
  /** Where the line starts: the first save, or the day the record began for a holding older than it. */
  from: string;
  /** The shares held as the record began. Null when the first save starts the line. */
  start: number | null;
  steps: SharesStep[];
}
export interface SymbolHistory {
  /** Newest first. */
  entries: HoldingChange[];
  /** Shares held now across every purchase. Null when one of them has no share count saved. */
  now: number | null;
  /** Some of it was saved before the record began, so what came before that day is not known. */
  older: boolean;
  /** The day the history goes back to. Null with nothing kept and nothing held. */
  since: string | null;
  /** The shares by the day they were saved. Null under two entries, all on one day, or with a share count missing. */
  line: SharesLine | null;
}

/** What the record holds about one company, its purchases joined. Each purchase keeps its own rows, and the line adds up those held after each day's saves. */
export function symbolHistory({ changes, held }: HoldingHistory, symbol: string, today: string): SymbolHistory {
  const name = symbol.toUpperCase();
  const counts = (lot: Lot | null): number | null => (lot?.held && lot.symbol === name ? lot.shares : 0);
  // In the order they were saved. Two in one save have one order too, which is their number.
  const inOrder = changes.filter((change) => isOf(change, name)).sort((a, b) => a.id - b.id);
  const known = new Set(changes.map(({ lot }) => lot));
  const addedHere = new Set(changes.filter(({ kind }) => kind === 'added').map(({ lot }) => lot));
  const lots = new Map<string, number | null>();
  let older = false;
  for (const { lot, shares } of held.filter((row) => row.symbol.toUpperCase() === name && !known.has(row.lot))) {
    older = true;
    lots.set(lot, shares);
  }
  for (const change of inOrder) {
    if (lots.has(change.lot)) continue;
    // A purchase with no "added" row, under this ticker or the one it had before, was saved before the record began.
    if (!addedHere.has(change.lot)) older = true;
    lots.set(change.lot, counts(change.before));
  }
  const sum = () => [...lots.values()].reduce<number | null>((total, shares) => (total === null || shares === null ? null : total + shares), 0);
  const start = sum();
  let whole = start !== null;
  const days = new Map<string, SharesStep>();
  for (const change of inOrder) {
    lots.set(change.lot, counts(change.after));
    const total = sum();
    if (total === null) {
      whole = false;
      continue;
    }
    const day = savedDay(change);
    // One mark a day. A day that added and changed is marked as changed, which is true of the whole of it.
    const mark = change.kind === 'added' && days.get(day)?.mark !== 'changed' ? 'added' : 'changed';
    days.set(day, { day, total: Math.round(total * 1e6) / 1e6, mark });
  }
  const steps = [...days.values()];
  const since = older ? KEPT_FROM : steps[0]?.day ?? (inOrder[0] ? savedDay(inOrder[0]) : null);
  const drawn = whole && inOrder.length >= 2 && since !== null && since < today && (older || steps.length > 1);
  return {
    entries: [...inOrder].reverse(),
    now: sum(),
    older,
    since,
    line: drawn ? { from: since, start: older ? start : null, steps } : null,
  };
}

export const entriesCount = (count: number) => `${count} ${count === 1 ? 'entry' : 'entries'}`;

/** Under the shares held: "4 entries since 12 Jan 2027", or "No change since 1 Jan 2027". */
export function sinceWords({ entries, since }: SymbolHistory): string | null {
  if (!since) return null;
  return `${entries.length ? entriesCount(entries.length) : 'No change'} since ${writtenDay(since)}`;
}

/** What a screen reader hears of the picture, from the same figures. */
export function lineWords({ from, start, steps }: SharesLine): string {
  const first = start === null ? [] : [`${formatShares(start)} on ${writtenDay(from)}`];
  return `Shares saved: ${[...first, ...steps.map(({ day, total }) => `${formatShares(total)} on ${writtenDay(day)}`)].join(', ')}`;
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Every company's entries, newest first, under the month each was saved in. */
export function byMonth(changes: readonly HoldingChange[]): Array<{ month: string; changes: HoldingChange[] }> {
  const months: Array<{ month: string; changes: HoldingChange[] }> = [];
  for (const change of [...changes].sort((a, b) => b.id - a.id)) {
    const day = savedDay(change);
    const month = `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
    const last = months.at(-1);
    if (last?.month === month) last.changes.push(change);
    else months.push({ month, changes: [change] });
  }
  return months;
}
