import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { LogoTile } from '@/components/LogoTile';
import { PageHeader } from '@/components/ScreenKitForms';
import { askHappening } from '@/components/chat/card-questions';
import { InTheNews, InTheNewsLoading, NoStoriesKept, type Mine } from '@/components/tickers/InTheNews';
import { newsCountsOn, type Pick } from '@/components/tickers/news-page-href';
import { stockRisks } from '@/components/tickers/stock-risks';
import { yourShare } from '@/components/tickers/your-share';
import { getDashboardData } from '@/lib/data';
import { tradingCurrency } from '@/lib/fx';
import { knownGroupName } from '@/lib/group-names';
import type { DailyPriceSeries } from '@/lib/live-signals';
import { getAccountLimits } from '@/lib/next-reader';

type Query = Record<'day' | 'outlet' | 'all', string | string[] | undefined>;

interface NewsPageProps {
  params: Promise<{ symbol: string }>;
  searchParams: Promise<Partial<Query>>;
}

const nameOf = async ({ params }: NewsPageProps) => decodeURIComponent((await params).symbol).toUpperCase();

/** What the address asks for: one day's stories, one outlet's, or every one. A word given twice is read as its first. */
function pickOf({ day, outlet, all }: Partial<Query>): Pick {
  const one = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  if (one(day)) return { day: one(day)! };
  if (one(outlet)) return { outlet: one(outlet)! };
  return one(all) ? { all: true } : null;
}

export async function generateMetadata(props: NewsPageProps) {
  return { title: `${await nameOf(props)} in the news` };
}

/**
 * One company in the news (mockups/holding-bad-press-v4-pictures.html, approved by the founder 27 Dec 2026): how many
 * stories, who ran them, how they rose and fell, its price on the same dates, and how much of it the reader holds.
 * Switched off, a kept address opens the stock page.
 */
export default async function TickerNewsPage(props: NewsPageProps) {
  const symbol = await nameOf(props);
  if (!newsCountsOn()) redirect(`/tickers/${encodeURIComponent(symbol)}`);
  const pick = pickOf(await props.searchParams);
  const history: { series?: DailyPriceSeries } = {};
  const data = await getDashboardData({ symbol, receive: (series) => { history.series = series; } });
  const signal = data.signals.find((row) => row.symbol.toUpperCase() === symbol);
  const company = signal?.companyName ?? data.tickers.find((row) => row.symbol.toUpperCase() === symbol)?.companyName;
  const real = data.mode === 'supabase' && signal?.sample !== true;
  // The others it is set beside: the US companies Lyra scans in the same group.
  const category = data.tickers.find((row) => row.symbol.toUpperCase() === symbol)?.category;
  const groupName = knownGroupName(category);
  const group = groupName ? { name: groupName, symbols: data.tickers.filter((row) => row.category === category && tradingCurrency(row.symbol) === 'USD').map((row) => row.symbol.toUpperCase()) } : null;
  // A list kept on the device is not here, so only an account is told what it holds.
  const account = data.mode === 'supabase' && data.lookAround !== true;
  const share = account && !data.unavailable ? yourShare(data.portfolio, symbol, data.fx ?? null) : null;
  const mine: Mine = !account ? null : data.unavailable ? 'unread' : share ?? 'none';
  const risks = real
    ? stockRisks({
        symbol, holdings: account ? data.portfolio : [], limits: share ? await getAccountLimits() : null, fx: data.fx ?? null, baseCurrency: data.baseCurrency ?? null,
        unavailable: data.unavailable === true, prices: history.series ?? null, now: new Date(),
      })
    : [];
  return (
    <AppShell data={data}>
      <div className="grid gap-[12px] pb-28 xl:pb-6" data-follows-text data-testid="in-the-news">
        {/* Back is not loaded ahead of a tap: the name may be the reader's own. */}
        <PageHeader title={company ?? symbol} sub={`${symbol} · in the news`} mark={<LogoTile symbol={symbol} />} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />
        {real ? (
          <Suspense fallback={<InTheNewsLoading />}>
            <InTheNews symbol={symbol} pick={pick} mine={mine} risks={risks} ask={askHappening(data, symbol)} group={group} />
          </Suspense>
        ) : <NoStoriesKept />}
      </div>
    </AppShell>
  );
}
