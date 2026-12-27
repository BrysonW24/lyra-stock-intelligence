import { useEffect, useState } from 'react';
import { listingRun, type ListingRun } from '@/components/ipos/listing-run';
import { requestHoldingCloses } from '@/lib/request-holding-closes';

export type ListingRuns = { status: 'reading' | 'failed' | 'read'; runs: Record<string, ListingRun> };

/**
 * What each listing has done since it listed, in one read of public closes asked for by ticker alone
 * (lib/request-holding-closes.ts). A listing with no closes of its own is not in `runs`.
 */
export function useListingRuns(listings: ReadonlyArray<{ symbol: string; ipoDate: string }>): ListingRuns {
  // One key for both, so a listing whose day the calendar moves is measured again.
  const key = [...new Set(listings.map(({ symbol, ipoDate }) => `${symbol} ${ipoDate}`))].sort().join(',');
  const [read, setRead] = useState<ListingRuns>({ status: 'reading', runs: {} });
  useEffect(() => {
    if (!key) return undefined;
    let here = true;
    setRead((before) => ({ status: 'reading', runs: before.runs }));
    const asked = key.split(',').map((each) => each.split(' ') as [symbol: string, listedOn: string]);
    void requestHoldingCloses([...new Set(asked.map(([symbol]) => symbol))].sort().join(','), '1y').then((answer) => {
      if (!here) return;
      if (!answer) {
        setRead((before) => ({ status: 'failed', runs: before.runs }));
        return;
      }
      const runs: Record<string, ListingRun> = {};
      for (const [symbol, listedOn] of asked) {
        const closes = answer[symbol];
        const run = closes ? listingRun(symbol, listedOn, closes) : null;
        if (run) runs[symbol] = run;
      }
      setRead({ status: 'read', runs });
    });
    return () => {
      here = false;
    };
  }, [key]);
  return key ? read : { status: 'read', runs: {} };
}
