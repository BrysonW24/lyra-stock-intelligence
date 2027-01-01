import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';
import { Coverage, CoverageLoading } from '@/components/tickers/Coverage';
import { NoStoriesKept } from '@/components/tickers/InTheNews';
import { newsCountsOn } from '@/components/tickers/news-page-href';
import { getDashboardData } from '@/lib/data';

interface CoveragePageProps {
  params: Promise<{ symbol: string }>;
}

const nameOf = async ({ params }: CoveragePageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: CoveragePageProps) {
  return { title: `All coverage of ${await nameOf(props)}` };
}

/**
 * How much one company is talked about, over time (mockups/news-coverage-v3.html), one tap down from the stock page's
 * "In the news". Behind the same switch as the other page drawn from this source: off, a kept address opens the stock page.
 */
export default async function CoveragePage(props: CoveragePageProps) {
  const symbol = await nameOf(props);
  if (!newsCountsOn()) redirect(`/tickers/${encodeURIComponent(symbol)}`);
  const data = await getDashboardData();
  const signal = data.signals.find((row) => row.symbol.toUpperCase() === symbol);
  const company = signal?.companyName ?? data.tickers.find((row) => row.symbol.toUpperCase() === symbol)?.companyName;
  return (
    <AppShell data={data}>
      <div className="grid gap-[12px] pb-28 xl:pb-6" data-follows-text data-testid="all-coverage">
        {/* Back is not loaded ahead of a tap: the name may be the reader's own. */}
        <PageHeader title={`${symbol} in the news`} sub={company} mark={<LogoTile symbol={symbol} />} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />
        {data.mode === 'supabase' && signal?.sample !== true ? (
          <Suspense fallback={<CoverageLoading />}>
            <Coverage symbol={symbol} tickers={data.tickers} />
          </Suspense>
        ) : <NoStoriesKept />}
      </div>
    </AppShell>
  );
}
