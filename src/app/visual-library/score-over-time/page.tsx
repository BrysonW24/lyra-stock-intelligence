import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { ScoreOverTimeLoading, ScoreOverTimeShown } from '@/components/tickers/ScoreOverTime';
import { getDashboardData } from '@/lib/data';
import { EDGES, READ, TOO_NEW } from './made-up';

export const metadata = { title: 'Visual library: the score over time' };

/**
 * A made-up company's score at each close in every state the card has, so a browser can press a day and measure what
 * opens (tests/e2e/score-over-time.e2e.ts). Nothing links here from a reader's screen.
 */
export default async function VisualLibraryScoreOverTimePage() {
  return (
    <AppShell data={await getDashboardData()}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <PageHeader title="The score over time" sub="A made-up company, for measuring" backHref="/visual-library" />
        <ScoreOverTimeShown read={READ} symbol="NWR" today={71} edges={EDGES} />
        <ScoreOverTimeShown read={TOO_NEW} symbol="NWR" today={71} edges={EDGES} />
        <ScoreOverTimeShown read={null} symbol="NWR" today={71} edges={EDGES} />
        <ScoreOverTimeLoading />
      </div>
    </AppShell>
  );
}
