import { Suspense } from 'react';
import { AppShell } from '@/components/AppShell';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';
import { CompanyCard } from '@/components/tickers/CompanyCard';
import { COUNTED_TITLE, CountedPage, CountedSub, PriceSpreadLoading } from '@/components/tickers/PriceSpreadCard';
import { getDashboardData } from '@/lib/data';

interface CountedPageProps {
  params: Promise<{ symbol: string }>;
}

const nameOf = async ({ params }: CountedPageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: CountedPageProps) {
  return { title: `${await nameOf(props)}: who is counted` };
}

/** Which of the other companies a stock's price is compared with, and why the rest are left out (mockups/free-cash-and-price-spread-v3.html), one tap down from the stock page. */
export default async function WhoIsCountedPage(props: CountedPageProps) {
  const symbol = await nameOf(props);
  const data = await getDashboardData();
  const live = data.mode === 'supabase';
  return (
    <AppShell data={data}>
      <div className="mx-auto grid w-full max-w-3xl gap-[12px] pb-28 xl:max-w-[1160px] xl:pb-6" data-follows-text data-testid="who-is-counted">
        <PageHeader
          title={COUNTED_TITLE}
          sub={live ? <Suspense fallback={symbol}><CountedSub symbol={symbol} /></Suspense> : symbol}
          mark={<LogoTile symbol={symbol} />}
          backFallback={`/tickers/${encodeURIComponent(symbol)}`}
          backPrefetch={false}
        />
        {live ? (
          <Suspense fallback={<PriceSpreadLoading />}><CountedPage symbol={symbol} /></Suspense>
        ) : (
          <CompanyCard title="No comparison here"><p className="text-sub text-ink-2">It needs Lyra&apos;s own scan, which is not running.</p></CompanyCard>
        )}
      </div>
    </AppShell>
  );
}
