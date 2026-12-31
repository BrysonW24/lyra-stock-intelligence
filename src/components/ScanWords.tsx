'use client';

import { useMinute } from '@/lib/use-minute';
import { useRelativeTime } from '@/lib/use-relative-time';
import { ACCOUNT_BARS_NOTE } from '@/lib/format';
import { notUpToDate, scanAge, upToDate, type ScanAge, type ScanRead } from '@/lib/scan-freshness';

/** What the line says when the data is not as it should be, or null while all is well. */
function wrongWords(age: ScanAge | null): string | null {
  if (!age) return null;
  if (age.kind === 'old') return `Data is ${age.age} old`;
  if (age.kind === 'behind') return `${upToDate(age)} up to date`;
  return { failed: 'Last scan failed', skipped: 'No recent scan', none: 'Scan time unknown' }[age.kind];
}

/**
 * How fresh the data is, as one quiet line in the top bar (mockups/top-bar-v3.html): grey while all is well, and amber
 * only when it needs the reader's eye. A few names with no new price stay grey, with the count beside the time; more than
 * one in ten are amber (mockups/partial-on-pages-v3.html, 7 and 7b). A phone's bar has no room for it; ScanAgeStrip says the same in words there,
 * from the same `scanAge`, so the two never disagree.
 *
 * `start` is the server's answer, so the first HTML already says it. After that the browser's own clock decides, each minute.
 */
export function ScanWords({ run, start = null, demo = false, unavailable = false }: { run: ScanRead; start?: ScanAge | null; demo?: boolean; unavailable?: boolean }) {
  const ago = useRelativeTime();
  const inBrowser = useMinute() !== null;
  const age = inBrowser ? scanAge(run) : start;
  // Said beside the time only while the rest of the line is well: an old or failed scan's count is not news.
  const few = run.late && run.late.names.length > 0 ? { late: run.late.names.length, of: run.late.of } : null;
  const wrong = demo ? 'Sample data' : unavailable ? 'Data unavailable' : wrongWords(age);
  const title = demo
    ? 'Demo data - illustrative sample signals, not a live market scan'
    : unavailable
      ? 'Live data could not be loaded'
      : wrong
        ? age?.kind === 'none' ? 'Check the date beside each price.' : [`Last scan: ${ago(run.finishedAt || null)}`, ...(age?.kind === 'behind' ? [notUpToDate(age)] : [])].join('\n')
        : [`Alert scan finished ${ago(run.finishedAt)}.`, ...(few ? [notUpToDate(few)] : []), 'Prices show their own source read times.', ACCOUNT_BARS_NOTE, 'Scans about every 30 minutes.'].join('\n');
  return (
    <span data-scan-words title={title} className={`hidden shrink-0 items-center gap-[6px] whitespace-nowrap text-sub sm:inline-flex ${wrong ? 'font-semibold text-accent' : 'text-ink-3'}`}>
      <span aria-hidden className={`h-[7px] w-[7px] shrink-0 rounded-full ${wrong ? 'bg-accent' : 'bg-ink-3'}`} />
      {/* The time arrives after the page does, so its room is held: it must not push the bar along. */}
      {wrong ?? <span>Scanned <span className="inline-block min-w-[78px]">{ago(run.finishedAt).replace(/ (sec|min)(?:ond|ute)s? ago$/, ' $1 ago')}</span></span>}
      {/* From 1024 to 1279 the daily view's sections fill the bar: there the count is in the title. */}
      {!wrong && few ? <span className="lg:hidden xl:inline">· {upToDate(few)}<span className="sr-only"> up to date</span></span> : null}
    </span>
  );
}
