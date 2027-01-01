import { PageHeader } from '@/components/ScreenKitForms';
import { AppShell } from '@/components/AppShell';
import { CommoditiesCard, CommoditiesFailed } from '@/components/CommoditiesCard';
import { MaterialBoard } from '@/components/commodities/MaterialRoles';
import { COMMODITIES } from '@/lib/commodities';
import { getDashboardData } from '@/lib/data';
import { hasSource, sidesOf } from '@/lib/world/material-roles';
import { companiesExposedTo } from '@/lib/value-chain';
import { readCommodityLines } from '@/lib/world/commodity-lines';
import { readCommodityPrices } from '@/lib/world/commodity-prices';
import { readMonthlyPrices } from '@/lib/world/monthly-prices';

export const metadata = { title: 'Commodities' };

export default async function CommoditiesPage() {
  // The lines are the same record over six months. A page with prices and no lines still shows its prices.
  const [data, read, monthly, lines] = await Promise.all([getDashboardData(), readCommodityPrices(), readMonthlyPrices(), readCommodityLines()]);
  const failed = read.status === 'failed';
  // A material somebody has read a page for comes before one with none, each in the catalogue's order.
  const sides = COMMODITIES.map(({ name }) => sidesOf(name, companiesExposedTo(name)));
  const board = [...sides.filter(hasSource), ...sides.filter((side) => !hasSource(side))];

  return (
    <AppShell data={data}>
      {/* explore-commodities-v3.html: one column on a phone; from 1280 the list has a chart beside it. */}
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-[1160px] xl:pb-6">
        <PageHeader title="Commodities" sub={failed ? 'Could not load' : 'The raw materials behind the build-out'} backHref="/" />
        {failed ? null : <MaterialBoard sides={board} />}
        {failed ? <CommoditiesFailed /> : <CommoditiesCard prices={read.status === 'ok' ? read.prices : {}} monthly={monthly} lines={lines} />}
      </div>
    </AppShell>
  );
}
