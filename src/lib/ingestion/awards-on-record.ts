import { AWARDS_KEPT_EACH } from '@/lib/gov-awards';

/**
 * Which saved contracts their company's last search does not speak against.
 *
 * A search keeps a company's largest few contracts, saved with that answer's own time. One the next answer left out keeps
 * its old row, with the amount it had then. Not being in the answer is not being off the record: with the answer full, a
 * contract no larger than those in it was only pushed out, and stays. One that would have had a place had its old amount
 * still stood does not: its money may have been taken back since. Nothing is deleted.
 */
type Row = Record<string, unknown>;

/** The kind the company searches save. The week's largest contracts and small companies' are lists of their own. */
export const SEARCHED_KIND = 'contract';
/** As long as an answer is kept for the Contracts page: past it, a company's last answer says nothing about today. */
export const ON_RECORD_DAYS = 30;
const DAY_MS = 86_400_000;
/** Rows of one answer share one time. This only allows for how a store rounds it. */
const SAME_ANSWER_MS = 60_000;

const tickersOf = (row: Row) => (Array.isArray(row.tickers) ? row.tickers.map((ticker) => String(ticker).toUpperCase()) : []);
const amountOf = (row: Row) => (row.amount_usd === null || row.amount_usd === undefined ? NaN : Number(row.amount_usd));
const readAt = (row: Row) => (typeof row.read_at === 'string' ? Date.parse(row.read_at) : NaN);

/** The companies whose searched contracts are among the rows. */
export const searchedCompanies = (rows: readonly Row[]): string[] =>
  [...new Set(rows.filter((row) => row.kind === SEARCHED_KIND).flatMap(tickersOf))];

/**
 * The rows without any contract that should have been in its company's newest answer and was not. `answers` are rows of
 * that answer, for a caller whose own rows were cut by day. Rows need kind, tickers, read_at, amount_usd and source_url.
 * A row that names no company, or has no time, is left for the caller to judge.
 */
export function stillOnRecord<T extends Row>(rows: readonly T[], now: Date, answers: readonly Row[] = []): T[] {
  // A cleared record is historical evidence, not a current award or a slot
  // in the latest top three. It cannot displace another contract.
  const current = (row: Row) => row.kind !== SEARCHED_KIND || amountOf(row) !== 0;
  rows = rows.filter(current);
  answers = answers.filter(current);
  const newest = new Map<string, number>();
  for (const row of [...rows, ...answers]) {
    const at = readAt(row);
    if (row.kind !== SEARCHED_KIND || Number.isNaN(at)) continue;
    for (const ticker of tickersOf(row)) newest.set(ticker, Math.max(at, newest.get(ticker) ?? at));
  }
  /** The amounts in each company's newest answer, by contract: the caller's rows and `answers` can hold the same one. */
  const held = new Map<string, Map<unknown, number>>();
  for (const row of [...rows, ...answers]) {
    if (row.kind !== SEARCHED_KIND) continue;
    for (const ticker of tickersOf(row)) {
      if (!(newest.get(ticker)! - readAt(row) <= SAME_ANSWER_MS)) continue;
      held.set(ticker, (held.get(ticker) ?? new Map<unknown, number>()).set(row.source_url, amountOf(row)));
    }
  }
  /** True when the answer was full and nothing in it is known to be smaller, so this one may only have been pushed out. */
  const pushedOut = (row: Row, ticker: string) => {
    // Older stored contracts can also receive corrections during this read.
    // Only the largest three set the threshold for displacement.
    const amounts = [...(held.get(ticker)?.values() ?? [])]
      .sort((a, b) => (Number.isNaN(b) ? Infinity : b) - (Number.isNaN(a) ? Infinity : a))
      .slice(0, AWARDS_KEPT_EACH);
    return amounts.length >= AWARDS_KEPT_EACH && !amounts.some((amount) => amount < amountOf(row));
  };
  return rows.filter((row) => {
    const at = readAt(row);
    const tickers = tickersOf(row);
    if (row.kind !== SEARCHED_KIND || Number.isNaN(at) || !tickers.length) return true;
    return now.getTime() - at <= ON_RECORD_DAYS * DAY_MS && tickers.some((ticker) => newest.get(ticker)! - at <= SAME_ANSWER_MS || pushedOut(row, ticker));
  });
}
