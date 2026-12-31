import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { dotStories } from '@/components/tickers/dot-story';
import { HowItIsDoingCard } from '@/components/tickers/HowItIsDoingCard';
import { numberDots, pinsOn } from '@/components/tickers/numbered-dots';
import { shareMarks } from '@/components/tickers/share-marks';
import { getDashboardData } from '@/lib/data';
import { ACTIONS, ITEMS, OWN, VIEWS } from './made-up';

export const metadata = { title: 'Visual library: what happened, on the line' };

/**
 * A made-up company's chart with its numbered dots, splits and dividends, so a browser can press one and measure what opens
 * (tests/e2e/company-events.e2e.ts). A real stock page draws these from live closes and stored filings, which a run
 * without a database does not have. Nothing links here from a reader's screen.
 */
export default async function VisualLibraryCompanyEventsPage({ searchParams }: { searchParams: Promise<{ state?: string }> }) {
  const { state = 'data' } = await searchParams;
  const actions = Object.hasOwn(ACTIONS, state) ? (ACTIONS[state] ?? null) : null;
  const numbered = numberDots(ITEMS, VIEWS[VIEWS.length - 1], OWN, 'NWR');
  return (
    <AppShell data={await getDashboardData()}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <PageHeader title="What happened, on the line" sub="A made-up company, for measuring" backHref="/visual-library" />
        <HowItIsDoingCard symbol="NWR" indexName="S&P 500" views={VIEWS} pins={VIEWS.map((view) => pinsOn(view, numbered.dots, OWN.dates))} stories={dotStories(ITEMS, numbered, OWN, 'NWR', 'USD')} marks={shareMarks(actions, OWN, 'USD', 'NWR', VIEWS, [])} />
      </div>
    </AppShell>
  );
}
