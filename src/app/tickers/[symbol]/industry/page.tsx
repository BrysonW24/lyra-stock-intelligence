import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';
import { AGAINST_TITLE } from '@/components/tickers/against-industry';
import { AgainstIndustryPage, AgainstIndustryPageLoading, IndustrySub, NoIndustryHere } from '@/components/tickers/AgainstIndustry';
import { getDashboardData } from '@/lib/data';

interface IndustryPageProps {
  params: Promise<{ symbol: string }>;
}

const nameOf = async ({ params }: IndustryPageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: IndustryPageProps) {
  return { title: `${await nameOf(props)} against its industry` };
}

/**
 * One stock against the middle company of its industry and each of the others (mockups/stock-against-industry-v3.html), one tap
 * down from the stock page and from a name opened on Radar.
 */
export default async function IndustryPage(props: IndustryPageProps) {
  const symbol = await nameOf(props);
  const data = await getDashboardData();
  const asked = data.mode === 'supabase' ? { symbol, tickers: data.tickers, signals: data.signals } : null;
  return (
    <AppShell data={data}>
      <div className="mx-auto grid w-full max-w-3xl gap-[12px] pb-28 xl:max-w-[1160px] xl:pb-6" data-follows-text data-testid="against-industry">
        {/* Back goes where the reader came from, so Radar keeps its place and filters; opened from a link it goes to the stock. */}
        <PageHeader
          title={AGAINST_TITLE}
          sub={asked ? <Suspense fallback={symbol}><IndustrySub {...asked} /></Suspense> : symbol}
          mark={<LogoTile symbol={symbol} />}
          backFallback={`/tickers/${encodeURIComponent(symbol)}`}
          backPrefetch={false}
        />
        {asked ? <Suspense fallback={<AgainstIndustryPageLoading />}><AgainstIndustryPage {...asked} /></Suspense> : <NoIndustryHere />}
      </div>
    </AppShell>
  );
}
