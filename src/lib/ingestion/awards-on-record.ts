/**
 * Which saved contracts their company's last search still stands behind.
 *
 * Each company is searched whole, and every contract that answer kept is saved with that answer's own time. A contract
 * the next answer left out keeps its old row, with the amount it had then: its money may have been taken back since. The
 * Contracts page has already dropped it, so no other screen may go on showing it. Nothing is deleted.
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
const readAt = (row: Row) => (typeof row.read_at === 'string' ? Date.parse(row.read_at) : NaN);

/** The companies whose searched contracts are among the rows. */
export const searchedCompanies = (rows: readonly Row[]): string[] =>
  [...new Set(rows.filter((row) => row.kind === SEARCHED_KIND).flatMap(tickersOf))];

/**
 * The rows without any contract its company's newest answer left out. `answers` are rows to date that answer by, for a
 * caller whose own rows were cut by day. A row that names no company, or has no time, is left for the caller to judge.
 */
export function stillOnRecord<T extends Row>(rows: readonly T[], now: Date, answers: readonly Row[] = []): T[] {
  const newest = new Map<string, number>();
  for (const row of [...rows, ...answers]) {
    const at = readAt(row);
    if (row.kind !== SEARCHED_KIND || Number.isNaN(at)) continue;
    for (const ticker of tickersOf(row)) newest.set(ticker, Math.max(at, newest.get(ticker) ?? at));
  }
  return rows.filter((row) => {
    const at = readAt(row);
    const tickers = tickersOf(row);
    if (row.kind !== SEARCHED_KIND || Number.isNaN(at) || !tickers.length) return true;
    return now.getTime() - at <= ON_RECORD_DAYS * DAY_MS && tickers.some((ticker) => newest.get(ticker)! - at <= SAME_ANSWER_MS);
  });
}
