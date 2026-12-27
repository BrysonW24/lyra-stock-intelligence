/**
 * Which way a pretend trade goes. A row of paper_trades is a buy unless its side says short (migration 163), so everything
 * that reads trades as buys has to leave shorts out.
 */

/** A row from before the column was there has no side, and every one of those is a buy. */
export interface Sided {
  side?: string | null;
}
export const isShort = (row: Sided) => row.side === 'short';

/** The database's code for a column it does not have. */
const NO_COLUMN = '42703';

/**
 * Read trades with the side of each. Until migration 163 is applied that read is refused, so it is asked again without:
 * every trade is then a buy, and `sides` is false so no short is offered. Null: they could not be read.
 */
export async function readTrades<Row>(read: (columns: string) => PromiseLike<{ data: unknown; error: { code?: string } | null }>, columns: string): Promise<{ rows: Array<Row & Sided>; sides: boolean } | null> {
  let answer = await read(`${columns}, side`);
  const sides = answer.error?.code !== NO_COLUMN;
  if (!sides) answer = await read(columns);
  return answer.error ? null : { rows: (answer.data ?? []) as Array<Row & Sided>, sides };
}
