import { BookOpen } from 'lucide-react';
import { AppShell } from '@/components/AppShell';
import { TryRow } from '@/components/practice/TryRow';
import { PlainRow } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { LessonOutline, SimpleLesson } from '@/components/simple/SimpleLesson';
import { WhyOneToWatch } from '@/components/tickers/WhyOneToWatch';
import { getDashboardData } from '@/lib/data';
import { demoDashboardData } from '@/lib/demo-data';
import { readingNudge } from '@/lib/learn-nudges';
import { watchReasons } from '@/lib/watch-reasons';
import type { SignalRow } from '@/types/scanner';

export const metadata = { title: 'Visual library: Lessons beside what you read' };

/** A made-up company with every reason the scan gives, so its card always has the two rows under them. */
const example: SignalRow = {
  ...demoDashboardData.signals[0]!, symbol: 'NWR', companyName: 'Northwind Robotics', score: 82, status: 'strong_setup', sample: undefined, priceFinal: true,
  scoredOn: 'daily', scoredDay: '2026-12-23', priceDay: '2026-12-23', volumeRatio: 2.4, distanceFromLow: 4.2, priceVsSma50: 1.5,
};

/**
 * The lesson card and the two rows on a stock (learn-nudges-v3.html), so a browser can picture them. On a stock page
 * they depend on the day's scan, so a run may draw neither. The first card reads this device's own lessons. Nothing
 * links here from a reader's screen.
 */
export default async function VisualLibraryLearnNudgesPage() {
  const reading = readingNudge(watchReasons(example));
  return (
    <AppShell data={await getDashboardData()}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <PageHeader title="Lessons beside what you read" sub="A made-up company, for measuring" backHref="/visual-library" />
        <SimpleLesson largest={41} />
        <WhyOneToWatch
          signal={example}
          mode="supabase"
          nudges={
            <>
              {reading ? <PlainRow icon={BookOpen} group="learn" chevron {...reading} /> : null}
              <TryRow symbol={example.symbol} cameFrom="stock_page" />
            </>
          }
        />
        <LessonOutline />
      </div>
    </AppShell>
  );
}
