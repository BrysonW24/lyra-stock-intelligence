import { bookFor } from '@/lib/updates/book';
import { PageHeader } from '@/components/ScreenKitForms';
import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { DataUnavailable } from '@/components/DataUnavailable';
import { FindingsFeed } from '@/components/findings/FindingsFeed';
import { getDashboardData } from '@/lib/data';
import { themesOf } from '@/lib/emerging-winner/themes';
import { getLiveFindings } from '@/lib/findings/server';
import { readScanLines } from '@/lib/watch-lines';

export const metadata = { title: 'What Lyra found' };

// Per-user, RLS-scoped live findings - must render at request time, not a build-time demo snapshot.
export const dynamic = 'force-dynamic';

export default async function FindingsPage() {
  const [data, live] = await Promise.all([getDashboardData(), getLiveFindings()]);
  // Prices, moves and 30-day lines for the names in the findings alone, from the scan the reader already has.
  const named = new Set(live.findings.map((finding) => finding.symbol));
  const signals = data.unavailable ? [] : data.signals.filter((signal) => !signal.sample && named.has(signal.symbol));

  return (
    <AppShell data={data}>
      <div data-follows-text className="space-y-3 pb-28 xl:pb-6">
        <PageHeader title="What Lyra found" sub="Setups written up, with their evidence" backHref="/" />
        {live.unavailable ? (
          <DataUnavailable what="your findings" />
        ) : (
          <Suspense fallback={<p className="text-xs text-ink-3">Loading findings...</p>}>
            <FindingsFeed
              book={bookFor(data)}
              findings={live.findings}
              statusesUnavailable={live.statusesUnavailable}
              signals={signals}
              themes={themesOf([...named])}
              mode={data.mode}
              lines={signals.length ? readScanLines({ ...data, signals }) : undefined}
            />
          </Suspense>
        )}
      </div>
    </AppShell>
  );
}
