import { useEffect, useState } from 'react';
import type { ScanLines } from '@/lib/watch-lines';

/** The 30-day lines once they are read. Until then, and when they cannot be, there are none and the rows stand without. */
export function useScanLines(lines: Promise<ScanLines> | undefined): ScanLines {
  const [read, setRead] = useState<ScanLines>({});
  useEffect(() => {
    if (!lines) return undefined;
    let here = true;
    lines.then((arrived) => { if (here) setRead(arrived); }, () => undefined);
    return () => { here = false; };
  }, [lines]);
  return read;
}
