import { after } from 'next/server';
import { tickerPagesFor } from '@/app/themes/[slug]/ticker-pages';
import { isLiveAward, type YearSales } from '@/components/gov/award-figures';
import { GovAwardsView } from '@/components/gov/GovAwardsView';
import type { getDashboardData } from '@/lib/data';
import { doneWithin } from '@/lib/done-within';
import { resolveGovAwards } from '@/lib/ingestion/usaspending';
import { readWeekContracts } from '@/lib/new-this-week';
import { keptCompanies } from '@/lib/sec/read';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSmallCapCompanies, getThemes } from '@/lib/world-radar';

/** The page never waits longer than this for sales: without them a contract opens with no bar. */
const SALES_WAIT_MS = 1_500;

/** Each company's sales for its last full year, from the filed accounts Lyra already keeps. This asks the SEC nothing. */
async function yearSales(symbols: string[]): Promise<Record<string, YearSales>> {
  const sales: Record<string, YearSales> = {};
  if (!symbols.length) return sales;
  const read = keptCompanies(symbols).then((kept) => {
    for (const [symbol, reading] of Object.entries(kept)) {
      const figures = reading?.figures;
      if (figures?.revenue && figures.revenue > 0) sales[symbol] = { usd: figures.revenue, yearTo: figures.periodEnd };
    }
  });
  // What came after the wait is not half given: the page gets a copy of what was read in time.
  await doneWithin(read.catch(() => undefined), SALES_WAIT_MS);
  return { ...sales };
}

/** The awards, streamed in behind the page. They are kept company by company, so this waits only when none are held. */
export async function GovAwardsRead({ title, data }: { title: string; data: Awaited<ReturnType<typeof getDashboardData>> }) {
  // Null is a copy with no database to keep the week in, as Solo is: it has no card, not one that says it did not load.
  const db = await createSupabaseServerClient().catch(() => undefined);
  const [awards, week] = await Promise.all([
    resolveGovAwards(),
    db === null ? undefined : readWeekContracts((db ?? null) as Parameters<typeof readWeekContracts>[0]),
  ]);
  const winners = [...new Set(awards.awards.filter(isLiveAward).flatMap((award) => award.tickers.slice(0, 1)))];
  // Only a stock page that can open is offered from an opened contract.
  const [pages, sales] = await Promise.all([
    tickerPagesFor([...new Set([...winners, ...(week?.contracts ?? []).map((contract) => contract.tickers[0]!)])], data),
    yearSales(winners),
  ]);
  const { rest } = awards;
  if (rest) {
    try {
      after(() => rest);
    } catch {
      // Outside a request (a render in a test) there is no "after": the next view reads the rest.
    }
  }
  return (
    // The view draws the header: an opened award takes its place, and a failed read changes its second line.
    <GovAwardsView
      title={title}
      companies={Object.fromEntries(data.signals.map((s) => [s.symbol, s.companyName]))}
      industries={Object.fromEntries(data.tickers.filter((t) => t.industry).map((t) => [t.symbol, t.industry]))}
      themes={Object.fromEntries(getThemes().map((theme) => [theme.slug, theme.name]))}
      watchThemes={[...new Set(getSmallCapCompanies().map(({ theme }) => theme))]}
      searched={getSmallCapCompanies().map(({ symbol, name }) => ({ symbol, name }))}
      noWeekHere={db === null}
      sales={sales}
      week={week}
      stockPages={Object.keys(pages).filter((symbol) => pages[symbol] === 'scanned')}
      awards={awards.awards}
      source={awards.source}
      fetchedAt={awards.fetchedAt}
      lastReadAt={awards.lastReadAt}
      missingRecipients={awards.missingRecipients}
      truncatedRecipients={awards.truncatedRecipients}
      foundCounts={awards.foundCounts}
      emptyCounts={awards.emptyCounts}
      searchCounts={awards.searchCounts}
      liveAwardCount={awards.liveAwardCount}
      readStatus={awards.readStatus}
      recipientsSucceeded={awards.recipientsSucceeded}
      recipientsQueried={awards.recipientsQueried}
      sourceSilent={awards.sourceSilent}
      stillReading={Boolean(rest)}
    />
  );
}
