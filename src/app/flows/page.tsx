import { AppShell } from '@/components/AppShell';
import { CapitalFlowsView } from '@/components/flows/CapitalFlowsView';
import { getDashboardData } from '@/lib/data';
import { readInsiderFeed } from '@/lib/emerging-winner/flow';
import { DEFAULT_DAY_ZONE } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';

export const metadata = { title: 'Insiders and expansion' };

export default async function FlowsPage() {
  const [data, feed, saved] = await Promise.all([getDashboardData(), readInsiderFeed(), savedZone()]);

  return (
    <AppShell data={data}>
      <CapitalFlowsView
        feed={feed}
        zone={saved ?? DEFAULT_DAY_ZONE}
        companies={Object.fromEntries(data.signals.map((s) => [s.symbol, s.companyName]))}
        industries={Object.fromEntries(data.tickers.filter((t) => t.industry).map((t) => [t.symbol, t.industry]))}
      />
    </AppShell>
  );
}
