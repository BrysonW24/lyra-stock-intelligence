import { useEffect, useRef, useState } from 'react';
import { finishedCloses, previousSessionClose } from '@/components/radar/finished-closes';
import { formatSharePrice } from '@/lib/format';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { noYear, withWeekday } from '@/lib/local-day';
import { pointsWithin } from '@/lib/price-range';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { formatMove, moveSide } from '@/lib/updates/flat-band';

/** A row's price and the day's move, both as printed. */
export type RowPrice = { value: string; sub?: string; tone: 'up' | 'down' | 'flat' };

/** What a row shows of a name: its last close with that day's move, and its last 30 days of closes. */
export type RowCloses = { price: RowPrice; line: number[]; to: string };

const LINE_DAYS = 30;
/** Past this many days "Wed" no longer says which Wednesday, so the move carries its date. */
const WEEK = 7;

/** A row's figures from a name's closes. Null with no close to show. */
export function rowCloses({ currency, points }: DailyPriceSeries, nowMs: number): RowCloses | null {
  const last = points.at(-1);
  if (!last) return null;
  const before = previousSessionClose({ currency, points });
  const move = before ? (last.value / before.value - 1) * 100 : null;
  const day = nowMs - Date.parse(last.date) < WEEK * 86_400_000 ? withWeekday(last.date).slice(0, 3) : noYear(last.date);
  return {
    price: { value: formatSharePrice(last.value, currency), sub: move === null ? day : `${formatMove(move)} ${day}`, tone: move === null ? 'flat' : moveSide(move) },
    line: pointsWithin(points, LINE_DAYS).map((point) => point.value),
    to: last.date,
  };
}

export type RowClosesRead = {
  status: 'reading' | 'failed' | 'read';
  rows: Record<string, RowCloses>;
  /** After a failed read only: asks once more, for the names still missing. */
  again?: () => void;
};

/**
 * The price, the day's move and the 30-day line of each name on a list, for names Lyra's scan does not hold. One read
 * of public closes, asked for by ticker alone and shared with the rest of the page (lib/request-holding-closes.ts).
 * A name with no closes is not in `rows`. Names come and go with a filter: what was read stays, and only a name not read
 * yet is asked for, so a failed read is never said over prices that are on the page.
 */
export function useRowCloses(symbols: readonly string[]): RowClosesRead {
  const key = [...new Set(symbols)].sort().join(',');
  const [read, setRead] = useState<RowClosesRead>({ status: 'reading', rows: {} });
  const [turn, setTurn] = useState(0);
  const held = useRef(new Set<string>());
  useEffect(() => {
    if (!key) return undefined;
    const missing = key.split(',').filter((symbol) => !held.current.has(symbol)).join(',');
    if (!missing) {
      setRead((before) => ({ status: 'read', rows: before.rows }));
      return undefined;
    }
    let here = true;
    setRead((before) => ({ status: 'reading', rows: before.rows }));
    void requestHoldingCloses(missing, '1y').then((answer) => {
      if (!here) return;
      // An answer with a blank for every name asked is a failed read too, unless prices are on the page already.
      const blank = answer && !held.current.size && Object.keys(answer).length > 0 && Object.values(answer).every((series) => !series);
      if (!answer || blank) {
        setRead((before) => ({ status: 'failed', rows: before.rows, again: () => setTurn((last) => last + 1) }));
        return;
      }
      const now = Date.now();
      const rows: Record<string, RowCloses> = {};
      for (const [symbol, series] of Object.entries(answer)) {
        const row = series ? rowCloses(finishedCloses(symbol, series), now) : null;
        if (!row) continue;
        rows[symbol] = row;
        held.current.add(symbol);
      }
      setRead((before) => ({ status: 'read', rows: { ...before.rows, ...rows } }));
    });
    return () => {
      here = false;
    };
  }, [key, turn]);
  // With no name to ask about there is nothing to wait for.
  return key ? read : { status: 'read', rows: read.rows };
}
