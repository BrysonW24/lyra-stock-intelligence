import { notFound } from 'next/navigation';
import { Action, Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { AppShell } from '@/components/AppShell';
import { RunUnread } from '@/components/emerging-winner/NoRun';
import { OpenedName } from '@/components/emerging-winner/EmergingWinnerView';
import { NoRun } from '@/components/emerging-winner/NoRun';
import { getDashboardData } from '@/lib/data';
import { loadEmergingWinnerName } from '@/lib/emerging-winner/load';
import { emergingNames } from '@/lib/emerging-winner/names';
import { runDay, runTime } from '@/lib/emerging-winner/run-time';
import { readAbout } from '@/lib/emerging-winner/about';
import { withFiled } from '@/lib/emerging-winner/filed';
import { rowOf } from '@/lib/emerging-winner/list';
import { themeOfName } from '@/lib/emerging-winner/themes';

export const dynamic = 'force-dynamic';

const TICKER = /^[A-Z0-9][A-Z0-9.-]{0,11}$/;

/** The tab is named for the name: "ASTS · Rising names". */
export async function generateMetadata({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol } = await params;
  return { title: `${decodeURIComponent(symbol).toUpperCase()} · Rising names` };
}

/**
 * A name from the Emerging Winner list, opened on its own page as explore-emerging-winners.html draws
 * it: back to the list, the name and what the company does, then the model's read of it.
 */
export default async function EmergingWinnerNamePage({ params }: { params: Promise<{ symbol: string }> }) {
  const { symbol: raw } = await params;
  const symbol = decodeURIComponent(raw).toUpperCase();
  const [data, queue, about] = await Promise.all([getDashboardData(), loadEmergingWinnerName(symbol), readAbout(symbol)]);
  const back = <PageHeader title={symbol} backFallback="/emerging-winners" />;

  if (queue.unavailable) {
    return (
      <AppShell data={data}>
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          {back}
          <RunUnread />
        </div>
      </AppShell>
    );
  }
  // As on the list: with no run to read, the sample names never stand in for one.
  if (queue.demo || queue.empty) {
    return (
      <AppShell data={data}>
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          {back}
          <NoRun queue={queue} />
          <Action quiet wide href="/emerging-winners">Back to Rising names</Action>
        </div>
      </AppShell>
    );
  }

  const result = queue.queue.find((r) => r.symbol.toUpperCase() === symbol);
  if (!result) {
    // The list changes with each run, so a link can outlive its name. Only an address that is no ticker is not a page.
    if (!TICKER.test(symbol)) notFound();
    return (
      <AppShell data={data}>
        <div data-follows-text className="mx-auto max-w-3xl space-y-3">
          {back}
          <Notice
            kind="info"
            headline="Not in this run"
            lines={[`${symbol} is not in the model's ${queue.generated_at ? `run of ${runTime(queue.generated_at)}` : 'latest run'}.`, 'The list changes with each run.']}
          />
          <Action quiet wide href="/emerging-winners">Back to Rising names</Action>
        </div>
      </AppShell>
    );
  }
  const names = emergingNames(data.signals ?? [], data.tickers ?? []);
  const themed = themeOfName(result.symbol);

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl space-y-[16px]">
        <PageHeader title={result.symbol} sub={rowOf(result, names[result.symbol], undefined, themed && { theme: themed.theme.slug, company: themed.company }).line ?? undefined} backFallback="/emerging-winners" />
        <OpenedName result={result} demo={false} about={withFiled(about, result.company, queue.generated_at)} theme={themed?.theme} />
        <SourceLine words={`Emerging Winner model, test run${queue.generated_at ? ` ${runDay(queue.generated_at)}` : ''}`} href="/models" />
      </div>
    </AppShell>
  );
}
