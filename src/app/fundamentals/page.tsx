import { PageHeader } from '@/components/ScreenKitForms';
import { after } from 'next/server';
import { AppShell } from '@/components/AppShell';
import { Notice, SourceLine } from '@/components/ScreenKit';
import { TryAgain } from '@/components/TryAgain';
import { SecFundamentalsView } from '@/components/fundamentals/SecFundamentalsView';
import { getDashboardData, unavailableDashboard } from '@/lib/data';
import { doneWithin } from '@/lib/done-within';
import { readIndustries } from '@/lib/ingestion/size-rank';
import { createSupabasePublicClient } from '@/lib/supabase/server';
import { annualPeers } from '@/lib/sec/annual-peers';
import { keptFundamentals, readSecFundamentals } from '@/lib/sec/read';

export const metadata = { title: 'Company figures' };
/** Room to finish reading SEC after the page has answered. */
export const maxDuration = 60;

/** The scan gives this page only each company's industry and the frame's scan line, so slow prices do not hold the figures. */
const SCAN_WAIT_MS = 8_000;
/** Longer than a view's own SEC read (8 seconds), and shorter than the one that finishes the rest, which a view can join. */
const FIGURES_WAIT_MS = 12_000;

export default async function FundamentalsPage() {
  const scan = getDashboardData();
  const reading = readSecFundamentals();
  const db = createSupabasePublicClient();
  const industryRead = db ? readIndustries(db).catch(() => null) : Promise.resolve(null);
  const [scanned, read, classified] = await Promise.all([doneWithin(scan, SCAN_WAIT_MS), doneWithin(reading, FIGURES_WAIT_MS), doneWithin(industryRead, SCAN_WAIT_MS)]);
  const groups = classified ? await industryRead : null;
  const data = scanned ? await scan : unavailableDashboard();
  const board = read ? await reading : await keptFundamentals();
  if (board.pending) after(() => readSecFundamentals({ budgetMs: 40_000 }));
  // A read that ran out of time with no company kept from earlier has nothing to show either.
  const nothing = read ? board.rows.every((row) => row.state === 'failed') : !board.rows.some((row) => row.state === 'ok');

  // The industry is the scan list's; a name with none stored shows none.
  const industries = Object.fromEntries(
    (data.tickers ?? []).flatMap((ticker) => (ticker.industry && ticker.industry.trim().toLowerCase() !== 'unknown' ? [[ticker.symbol, ticker.industry.trim()]] : [])),
  );

  const today = new Date().toISOString().slice(0, 10);
  const peers = Object.fromEntries(groups ? board.rows.flatMap((row) =>
    row.state === 'ok' && row.annual ? [[row.symbol, annualPeers({ ...row, annual: row.annual }, board.rows, groups, today)] as const] : [],
  ) : []);

  return (
    <AppShell data={data}>
      {nothing ? (
        // explore-fundamentals-v3.html, "Could not load": one red notice, Try again, and nothing in its place.
        // A read kept from earlier would have given its rows, so there is none to show here.
        <div data-follows-text className="mx-auto max-w-xl space-y-[12px] pb-28 xl:pb-6">
          <PageHeader title="Company figures" sub="Could not load" backHref="/" />
          <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
          <TryAgain />
          <SourceLine words="Figures: SEC EDGAR, no earlier read kept" />
        </div>
      ) : (
        <SecFundamentalsView rows={board.rows} industries={industries} industryPeers={peers} />
      )}
    </AppShell>
  );
}
