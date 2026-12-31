import { useEffect, useState } from 'react';
import type { IndustryMoves } from '@/lib/market/against-industry-read';
import type { ScanLines } from '@/lib/watch-lines';

/** What a read the page did not wait for brings, once it arrives. Until then, and when it cannot be had, it is empty. */
function useArrived<T extends object>(coming: Promise<T> | undefined, empty: T): T {
  const [read, setRead] = useState<T>(empty);
  useEffect(() => {
    if (!coming) return undefined;
    let here = true;
    coming.then((arrived) => { if (here) setRead(arrived); }, () => undefined);
    return () => { here = false; };
  }, [coming]);
  return read;
}

const NO_LINES: ScanLines = {};
const NO_MOVES: IndustryMoves = {};

/** The 30-day lines once they are read. Without them the rows stand without. */
export const useScanLines = (lines: Promise<ScanLines> | undefined): ScanLines => useArrived(lines, NO_LINES);

/** Each name's last move against its industry once it is worked out. Without it an opened name has no row for it. */
export const useIndustryMoves = (moves: Promise<IndustryMoves> | undefined): IndustryMoves => useArrived(moves, NO_MOVES);
