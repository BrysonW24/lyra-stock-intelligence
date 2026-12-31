import { useEffect, useState } from 'react';
import { finishedCloses } from '@/components/radar/finished-closes';
import { rowCloses, type RowCloses } from '@/components/radar/useRowCloses';
import type { ClosesByName } from '@/components/smallcaps/day';
import type { IndexSeries } from '@/lib/portfolio-frame';
import { requestHoldingCloses } from '@/lib/request-holding-closes';
import { requestPortfolioFrame } from '@/lib/request-portfolio-frame';

export type SmallCapCloses = {
  /** `failed` is a read with no close for any name, too. */
  status: 'reading' | 'failed' | 'read';
  closes: ClosesByName;
  /** What each name's row prints. */
  rows: Record<string, RowCloses>;
  /** After a failed read only: asks once more. */
  again?: () => void;
};

const NONE_YET: SmallCapCloses & { key: string } = { key: '', status: 'reading', closes: {}, rows: {} };

/**
 * A year of daily closes for every small company on the list, in one read: public prices, asked for by ticker alone
 * (lib/request-holding-closes.ts). All of them are read, not only the rows on screen, because the first card is about
 * all of them.
 */
export function useSmallCapCloses(symbols: readonly string[]): SmallCapCloses {
  const key = [...new Set(symbols)].sort().join(',');
  const [read, setRead] = useState(NONE_YET);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    if (!key) return undefined;
    let here = true;
    void requestHoldingCloses(key, '1y').then((answer) => {
      if (!here) return;
      const now = Date.now();
      const closes: ClosesByName = {};
      const rows: Record<string, RowCloses> = {};
      for (const symbol of key.split(',')) {
        const series = answer?.[symbol];
        const finished = series ? finishedCloses(symbol, series) : null;
        const row = finished ? rowCloses(finished, now) : null;
        if (!finished || !row) continue;
        closes[symbol] = finished;
        rows[symbol] = row;
      }
      const again = () => {
        setRead(NONE_YET);
        setTurn((last) => last + 1);
      };
      setRead(Object.keys(rows).length ? { key, status: 'read', closes, rows } : { key, status: 'failed', closes, rows, again });
    });
    return () => {
      here = false;
    };
  }, [key, turn]);
  if (!key) return { status: 'read', closes: {}, rows: {} };
  return read.key === key ? read : { status: 'reading', closes: {}, rows: {} };
}

/** The S&P 500's daily closes, from the read Portfolio uses. Null until it is in, and when it could not be read. */
export function useSp500(): IndexSeries | null {
  const [index, setIndex] = useState<IndexSeries | null>(null);
  useEffect(() => {
    let here = true;
    void requestPortfolioFrame().then((frame) => {
      if (here) setIndex(frame?.indices.USD ?? null);
    });
    return () => {
      here = false;
    };
  }, []);
  return index;
}
