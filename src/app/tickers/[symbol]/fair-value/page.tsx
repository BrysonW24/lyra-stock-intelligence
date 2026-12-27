import { redirect } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { Notice } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { FairValueUnread } from '@/components/tickers/FairValueCard';
import { readFairValueOnce } from '@/components/tickers/FairValueOnPage';
import { FairValueWorkings } from '@/components/tickers/FairValueWorkings';
import { getDashboardData } from '@/lib/data';
import { fairValueOn } from '@/lib/fair-value/on';
import { writtenDay } from '@/lib/local-day';

interface FairValuePageProps {
  params: Promise<{ symbol: string }>;
}

const nameOf = async ({ params }: FairValuePageProps) => decodeURIComponent((await params).symbol).toUpperCase();

export async function generateMetadata(props: FairValuePageProps) {
  return { title: `How ${await nameOf(props)}'s estimate was worked out` };
}

/**
 * "How this was worked out", one tap from the fair-value card (mockups/stock-fair-value-marks-v3.html): every range, every
 * assumption, every figure with its date and the companies beside it. It reads what Lyra already keeps and asks no other
 * site. Switched off, a kept address opens the stock page.
 */
export default async function FairValuePage(props: FairValuePageProps) {
  const symbol = await nameOf(props);
  if (!fairValueOn()) redirect(`/tickers/${encodeURIComponent(symbol)}`);
  const data = await getDashboardData();
  const signal = data.signals.find((row) => row.symbol.toUpperCase() === symbol);
  const company = signal?.companyName ?? data.tickers.find((row) => row.symbol.toUpperCase() === symbol)?.companyName ?? symbol;
  // Without a price there is nothing to set beside a range, so a name not on the scan is answered before any read. A
  // failed read has no rows either, and is not the same thing.
  const none =
    data.unavailable ? null
    : data.mode === 'demo' || signal?.sample ? 'It is worked out from company accounts, and sample data has none.'
    : data.mode !== 'supabase' ? 'It is worked out from stored company accounts, and this copy of Lyra keeps none.'
    : !signal ? `Lyra does not scan ${symbol}, so it has no price to set beside a range.`
    : null;
  const view = data.unavailable ? 'unread' : none === null ? await readFairValueOnce(symbol, company, data.signals) : null;
  return (
    <AppShell data={data}>
      <div className="grid gap-[12px] pb-28 xl:pb-6" data-testid="fair-value-screen">
        {/* Back is not loaded ahead of a tap: the name may be the reader's own. */}
        <PageHeader title="How this was worked out" sub={view && view !== 'unread' ? `${company}, ${writtenDay(view.today)}` : company} backHref={`/tickers/${encodeURIComponent(symbol)}`} backPrefetch={false} />
        {view === 'unread' ? <FairValueUnread /> : view ? <FairValueWorkings view={view} /> : <Notice headline="There is no estimate here." lines={none ? [none] : []} />}
      </div>
    </AppShell>
  );
}
