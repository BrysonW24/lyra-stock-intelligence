import { PageHeader } from '@/components/ScreenKitForms';
import { AppShell } from '@/components/AppShell';
import { CommoditiesCard, CommoditiesFailed } from '@/components/CommoditiesCard';
import { getDashboardData } from '@/lib/data';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { readMonthlyPrices } from '@/lib/world/monthly-prices';

export const metadata = { title: 'Commodities' };

export default async function CommoditiesPage() {
  // The lines are the same record over six months. A page with prices and no lines still shows its prices.
  const [data, read, monthly, lines] = await Promise.all([getDashboardData(), readCommodityPrices(), readMonthlyPrices(), readCommodityLines()]);
  const failed = read.status === 'failed';

  return (
    <AppShell data={data}>
      {/* explore-commodities-v3.html: one column on a phone; from 1280 the list has a chart beside it. */}
      <div className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-[1160px] xl:pb-6">
        <PageHeader title="Commodities" sub={failed ? 'Could not load' : 'The raw materials behind the build-out'} backHref="/" />
        {failed ? <CommoditiesFailed /> : <CommoditiesCard prices={read.status === 'ok' ? read.prices : {}} monthly={monthly} lines={lines} />}
      </div>
    </AppShell>
  );
}
