import { localDayIso } from '@/lib/local-day';
import { AppShell } from '@/components/AppShell';
import { ChartPackView } from '@/components/economy/ChartPackView';
import { packRead } from '@/components/economy/pack-read';
import { getDashboardData } from '@/lib/data';
import { CHART_PACK } from '@/lib/economy/chart-pack-map';

export const metadata = {
  title: 'RBA Chart Pack',
  description: "Lyra's own drawings of the charts in the RBA Chart Pack that official ABS and RBA figures support, each with its source.",
};

// Same contract as /economy: every fetch degrades to an honest gap, and a fresh release is picked up when the cache turns.
export const dynamic = 'force-dynamic';
/** Room to finish asking the ABS and the RBA after the page has answered. */
export const maxDuration = 60;

export default async function ChartPackPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  const { section } = await searchParams;
  const [data, { held, asked }] = await Promise.all([getDashboardData(), packRead(CHART_PACK.find((s) => s.slug === section))]);
  return (
    <AppShell data={data}>
      {/* `asked` is still on its way: the page stands with what is held, and the figures join it where they belong. */}
      <ChartPackView today={localDayIso(new Date())} section={section} read={held} asked={asked} />
    </AppShell>
  );
}
