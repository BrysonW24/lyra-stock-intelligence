import { PageHeader } from '@/components/ScreenKitForms';
import { AppShell } from '@/components/AppShell';
import { EmergingWinnerView } from '@/components/emerging-winner/EmergingWinnerView';
import { NoRun, RunUnread } from '@/components/emerging-winner/NoRun';
import { getDashboardData } from '@/lib/data';
import { listOf } from '@/lib/emerging-winner/list';
import { loadEmergingWinnerQueue } from '@/lib/emerging-winner/load';
import { emergingNames } from '@/lib/emerging-winner/names';
import { themedNames } from '@/lib/emerging-winner/themes';
import { groupsBySymbol } from '@/lib/group-names';

export const metadata = {
  title: 'Rising names',
  description: 'Small companies that resemble past winners, for research and not advice.',
};

export const dynamic = 'force-dynamic';

export default async function EmergingWinnersPage() {
  const [data, queue] = await Promise.all([getDashboardData(), loadEmergingWinnerQueue()]);
  return (
    <AppShell data={data}>
      {queue.unavailable ? (
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          <PageHeader title="Rising names" sub="Small companies that resemble past winners" backHref="/" />
          <RunUnread />
        </div>
      ) : queue.demo || queue.empty ? (
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          <PageHeader title="Rising names" sub="Small companies that resemble past winners" backHref="/" />
          <NoRun queue={queue} />
        </div>
      ) : (
        // "Company · industry" for the names the scan list knows, the company for those in a Lyra theme or filed with the SEC; the rest show the model's own archetype.
        <EmergingWinnerView list={listOf(queue, emergingNames(data.signals ?? [], data.tickers ?? []), groupsBySymbol(data.tickers ?? []), themedNames())} />
      )}
    </AppShell>
  );
}
