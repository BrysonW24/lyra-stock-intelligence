'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { LocalTime } from '@/components/LocalTime';
import { ICON } from '@/components/ScreenKit';
import { Sentences } from '@/components/Sentences';
import { notUpToDate, scanAge, type ScanAge, type ScanRead } from '@/lib/scan-freshness';
import { useMinute } from '@/lib/use-minute';

/**
 * Under 640px the header has no room for its Live / Stale mark, so a phone said nothing when the scan
 * behind the page was hours old or had stopped early. This strip says it in words, with the time, in the
 * same amber strip the offline notice uses. It draws nothing while the scan is fresh and most names
 * have a new price (mockups/partial-on-pages-v3.html, 8), and nothing from 640px up, where the header's mark already says it.
 *
 * `start` is the server's answer (AppShell), so the strip is in the first HTML. It used to be worked out only
 * once the browser took over, so on a phone it arrived late and pushed every page down. After that the browser's
 * own clock decides, each minute: a page left open past the two-hour line says so without being loaded again.
 */
export function ScanAgeStrip({ run, start = null }: { run: ScanRead; start?: ScanAge | null }) {
  const inBrowser = useMinute() !== null;
  const age = inBrowser ? scanAge(run) : start;
  if (!age) return null;
  // One sentence to a line, through the kit. Not a live region: the strip is there from the first read of the
  // page, and the offline notice beside it is the one that announces a change.
  const lines: ReactNode[] =
    age.kind === 'old'
      ? [<>Scores and setups are from <LocalTime iso={age.at} />.</>]
      : age.kind === 'failed'
        ? [age.at ? <>It stopped at <LocalTime iso={age.at} />.</> : null, 'Scores may be from an earlier scan.']
        : age.kind === 'behind'
          ? ['Lists are missing them for now.']
          : age.kind === 'skipped'
            ? ['Scores are from an earlier scan.']
            : ['Check the date beside each price.'];
  const headline =
    age.kind === 'old'
      ? `The last scan finished ${age.age} ago.`
      : age.kind === 'failed'
        ? 'The last scan did not finish.'
        : age.kind === 'behind'
          ? notUpToDate(age)
          : age.kind === 'skipped'
            ? 'No scan has run lately.'
            : 'Scan time unknown.';
  const words = <Sentences headline={headline} lines={lines} headlineClassName="text-body text-ink" />;
  return (
    <div role="note" data-testid="scan-age" className="border-b border-accent-border bg-accent-tint text-sub text-ink-2 sm:hidden">
      {/* Late names open where they are listed, by pressing the strip itself, as drawn (8 and 8b). */}
      {age.kind === 'behind' ? (
        <Link href="/radar?show=behind" prefetch={false} className="flex min-h-11 items-center gap-[12px] px-4 py-2">
          <span className="min-w-0 flex-1">{words}</span>
          <ChevronRight aria-hidden size={ICON.small} strokeWidth={ICON.stroke} className="shrink-0 text-ink-3" />
        </Link>
      ) : (
        <p className="px-4 py-2">{words}</p>
      )}
    </div>
  );
}
