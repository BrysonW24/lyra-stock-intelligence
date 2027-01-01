import { AppShell } from '@/components/AppShell';
import { BriefingView } from '@/components/briefing/BriefingView';
import { briefingPrices } from '@/components/briefing/item-prices';
import { getBriefings } from '@/lib/briefing-live';
import { getDashboardData } from '@/lib/data';
import { bookFor } from '@/lib/updates/book';

export const metadata = { title: 'AI Briefing' };

/**
 * The AI briefing page - the in-app home of the evening briefing the worker sends to Telegram and
 * push. Every account can read it here whether or not a channel is connected, which is what makes
 * "everyone who has the app gets it" true rather than hoped for.
 */
export default async function BriefingPage({ searchParams }: { searchParams?: Promise<{ story?: string | string[]; edition?: string | string[] }> }) {
  const [data, dataset, asked] = await Promise.all([getDashboardData(), getBriefings(), searchParams]);
  // A headline on Home or Updates names its story; an evening picked on the page names itself.
  const one = (value?: string | string[]) => (typeof value === 'string' ? value : undefined);
  // An opened item names its company as the reader's list does ("NBIS · Nebius Group · ...").
  const named = new Set(dataset.briefings.flatMap((briefing) => briefing.items.flatMap((item) => item.lyraSymbols)));
  const companies = Object.fromEntries(
    data.tickers.filter((ticker) => named.has(ticker.symbol)).map((ticker) => [ticker.symbol, { name: ticker.companyName, industry: ticker.industry }]),
  );

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:max-w-none xl:pb-6">
        <BriefingView
          story={one(asked?.story)}
          edition={one(asked?.edition)}
          briefings={dataset.briefings}
          source={dataset.source}
          failed={dataset.failed}
          companies={companies}
          prices={briefingPrices(data, named)}
          book={bookFor(data)}
        />
      </div>
    </AppShell>
  );
}
