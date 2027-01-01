import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { ChartsView } from '@/components/charts/ChartsView';
import { getDashboardData } from '@/lib/data';
import { getEconomyRead } from '@/lib/economy/live';
import { getUsFigures } from '@/lib/economy/us';
import { readChartedCloses } from '@/lib/world/charted';

export const metadata = { title: 'Charts' };

// The stored ABS and RBA series are cached per series and degrade to a gap; dynamic so a fresh release shows.
export const dynamic = 'force-dynamic';

export default async function ChartsPage() {
  const data = await getDashboardData();
  // The sample tour draws its own boards; every other mode draws the stored series and Lyra's recorded closes.
  const [read, stored, us] = data.mode === 'demo' ? [undefined, undefined, undefined] : await Promise.all([getEconomyRead({ charts: true }), readChartedCloses(), getUsFigures()]);
  const economy = read && [...new Map(read.questions.flatMap((q) => q.indicators).map((i) => [i.id, i])).values(), ...(us?.indicators ?? [])];

  return (
    <AppShell data={data}>
      {/* explore-charts-v3.html: one column on a phone; at 1280 the leading chart sits beside the tiles. */}
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-[1160px] xl:pb-6">
        <PageHeader title="Charts" sub={data.unavailable && data.mode === 'supabase' ? 'Could not load' : 'Any series Lyra holds, drawn'} backHref="/" />
        <ChartsView data={data} economy={economy} usReadOn={us?.readOn} stored={stored} />
      </div>
    </AppShell>
  );
}
