import { useEffect, useState } from 'react';
import type { ScanLines } from '@/lib/watch-lines';

const NONE: ScanLines = {};

/**
 * The 30-day lines the server is still reading when a list opens (`readScanLines`), once they are read. Until then, and
 * when they cannot be, there are none and the rows stand without: a list never waits for its small lines.
 */
export function useScanLines(lines?: Promise<ScanLines>): ScanLines {
  const [read, setRead] = useState<ScanLines>(NONE);
  useEffect(() => {
    if (!lines) return;
    let here = true;
    lines.then((arrived) => { if (here) setRead(arrived); }, () => undefined);
    return () => { here = false; };
  }, [lines]);
  return read;
}
