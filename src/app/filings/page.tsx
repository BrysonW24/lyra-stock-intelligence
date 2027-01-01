import { bookFor } from '@/lib/updates/book';
import { after } from 'next/server';
import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { FilingsView } from '@/components/filings/FilingsView';
import { readWords } from '@/components/filings/filings-words';
import { scanPrices } from '@/components/filings/scan-prices';
import { getDashboardData } from '@/lib/data';
import { groupsBySymbol } from '@/lib/group-names';
import { DEFAULT_DAY_ZONE } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { readSecFilings } from '@/lib/sec/filings-live';
import { readComparedAccessions } from '@/lib/sec/filing-comparison';
import { accessionFromUrl, readSummarisedAccessions } from '@/lib/sec/filing-summaries';

export const metadata = { title: 'Company filings' };
/** Room to finish reading SEC after the page has answered. */
export const maxDuration = 60;

/** explore-filings-v3.html: what the scanned companies filed with SEC in the last 30 days, and each one's price. */
export default async function FilingsPage() {
  const [data, live, saved] = await Promise.all([getDashboardData(), readSecFilings({ budgetMs: 4_000 }), savedZone()]);
  if (live.pending) {
    try {
      after(() => readSecFilings({ budgetMs: 40_000 }));
    } catch {
      // Outside a request (a render in a test) there is no "after": the next view reads the rest.
    }
  }

  // Which listed filings have a stored summary, and which reports a comparison. One that has none, or could not be
  // checked, opens SEC EDGAR, and the list says when they could not be checked.
  const filings = [...live.rows, ...(live.older ?? [])];
  const numbers = (rows: typeof filings) => rows.map((row) => accessionFromUrl(row.url) ?? '');
  const [summarised, compared] = await Promise.all([
    readSummarisedAccessions(numbers(filings)),
    readComparedAccessions(numbers(filings.filter(({ form }) => form === '10-K' || form === '10-Q'))),
  ]);
  // The price and the day's move of the companies listed, from the scan the reader already has.
  const named = new Set(filings.map((row) => row.symbol));
  const prices = data.unavailable ? {} : scanPrices(data.signals.filter((signal) => named.has(signal.symbol)), data.mode);
  // The time of the read, worded here in the reader's own zone so the server and the phone agree.
  const read = live.readAt ? readWords(live.readAt, saved ?? DEFAULT_DAY_ZONE) : '';

  const tracked = live.read + live.pending;
  return (
    <AppShell data={data}>
      <div data-follows-text className="mb-[12px]">
        <PageHeader title="Company filings" sub={live.unavailable ? 'Could not load' : tracked === 1 ? '1 ticker tracked' : `${tracked} tickers tracked`} backFallback="/" />
      </div>
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:max-w-none xl:pb-6">
        <Suspense fallback={null}>
          <FilingsView
            live={live}
            book={bookFor(data)}
            summarised={[...summarised.found]}
            compared={[...compared.found]}
            unchecked={{ summaries: summarised.unread, comparisons: compared.unread }}
            groups={groupsBySymbol(data.tickers ?? [])}
            read={read || undefined}
            prices={prices}
          />
        </Suspense>
      </div>
    </AppShell>
  );
}
