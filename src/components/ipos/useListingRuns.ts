import { useEffect, useRef, useState } from 'react';
import { listingRun, type ListingRun } from '@/components/ipos/listing-run';
import { requestHoldingCloses } from '@/lib/request-holding-closes';

export type ListingRuns = {
  status: 'reading' | 'failed' | 'read';
  runs: Record<string, ListingRun>;
  /** After a failed read only: asks once more, for the listings still missing. */
  again?: () => void;
};

/**
 * What each listing has done since it listed, in one read of public closes asked for by ticker alone
 * (lib/request-holding-closes.ts). A listing with no closes of its own is not in `runs`.
 */
export function useListingRuns(listings: ReadonlyArray<{ symbol: string; ipoDate: string }>): ListingRuns {
  // One key for both, so a listing whose day the calendar moves is measured again.
  const key = [...new Set(listings.map(({ symbol, ipoDate }) => `${symbol} ${ipoDate}`))].sort().join(',');
  const [read, setRead] = useState<ListingRuns & { key: string }>({ key: '', status: 'reading', runs: {} });
  const [turn, setTurn] = useState(0);
  // Show all adds listings. Carry forward only recently measured runs from this screen with the same ticker AND day.
  const held = useRef(new Map<string, { run: ListingRun; at: number }>());
  useEffect(() => {
    if (!key) {
      held.current.clear();
      return undefined;
    }
    let here = true;
    const runs: ListingRuns['runs'] = {};
    const needed = new Map<string, string>();
    const now = Date.now();
    const pairs = new Set(key.split(','));
    for (const [pair, { at }] of held.current) {
      if (!pairs.has(pair) || now - at >= 5 * 60_000) held.current.delete(pair);
    }
    for (const pair of pairs) {
      const [symbol, listedOn] = pair.split(' ') as [string, string];
      const kept = held.current.get(pair);
      if (kept) runs[symbol] = kept.run;
      else needed.set(symbol, listedOn);
    }
    setRead({ key, status: needed.size ? 'reading' : 'read', runs });
    if (!needed.size) return undefined;
    void requestHoldingCloses([...needed.keys()].join(','), '1y').then((answer) => {
      if (!here) return;
      if (!answer) {
        setRead({ key, status: 'failed', runs, again: () => setTurn((last) => last + 1) });
        return;
      }
      const next = { ...runs };
      for (const [symbol, listedOn] of needed) {
        const closes = answer[symbol];
        const run = closes ? listingRun(symbol, listedOn, closes) : null;
        if (!run) continue;
        next[symbol] = run;
        held.current.set(symbol + ' ' + listedOn, { run, at: now });
      }
      setRead({ key, status: 'read', runs: next });
    });
    return () => {
      here = false;
    };
  }, [key, turn]);
  if (!key) return { status: 'read', runs: {} };
  return read.key === key ? read : { status: 'reading', runs: {} };
}
