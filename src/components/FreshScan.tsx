'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { scanAge } from '@/lib/scan-freshness';
import { useMinute } from '@/lib/use-minute';

/** How long after one read of the page before the next. During an outage a page that is being looked at asks this often. */
export const ASK_AGAIN_MS = 10 * 60_000;

/**
 * A page left open, or brought back from the background, still holds the scan it was opened with. Once the bar has
 * something to say about that scan, the page's data is read again, so "the last scan finished 5 hours ago" is said of the
 * newest scan and not of the newest one this page has seen. Only while it is being looked at. What is typed or opened on
 * the page stays as it is. Draws nothing.
 */
export function FreshScan({ run }: { run: { status: string; finishedAt: string } }) {
  const router = useRouter();
  const minute = useMinute();
  const asked = useRef<number | null>(null);
  useEffect(() => {
    const now = Date.now();
    // The page has only just been read.
    if (asked.current === null) asked.current = now;
    if (document.visibilityState !== 'visible' || now - asked.current < ASK_AGAIN_MS) return;
    if (scanAge(run, now) === null) return;
    asked.current = now;
    router.refresh();
  }, [minute, run, router]);
  return null;
}
