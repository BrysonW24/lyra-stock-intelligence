import { AppShell } from '@/components/AppShell';
import { Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { TryAgain } from '@/components/TryAgain';
import { ComparisonLab } from '@/components/comparison/ComparisonLab';
import { readComparedCompanies } from '@/lib/comparison-company';
import { getDashboardData } from '@/lib/data';
import { readPlaces } from '@/lib/research/places-read';

export const metadata = { title: 'Compare names' };

/** `?name=AMD`, from a stock's own page, opens Compare with that stock chosen. Any other value is left alone. */
const named = (name: string | string[] | undefined) => (typeof name === 'string' && /^[A-Za-z0-9.^=-]{1,12}$/.test(name) ? name.toUpperCase() : undefined);

export default async function ComparisonPage({ searchParams }: { searchParams: Promise<{ name?: string | string[] }> }) {
  const start = named((await searchParams).name);
  const data = await getDashboardData();
  const filed = data.unavailable ? null : await readComparedCompanies(data.signals);

  // Not waited for: the page is drawn with its scores and the places join them. A copy with no scan of its own has none.
  const places = data.mode === 'supabase' && !data.unavailable ? readPlaces() : undefined;

  return (
    <AppShell data={data}>
      {/* explore-comparison-v3.html: one column on a phone; from 1280 the names and the chart with both tables beside them. */}
      <div data-follows-text className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-[1160px] xl:pb-6">
        <PageHeader title="Compare names" sub={data.unavailable ? 'Could not load' : 'Up to six names, side by side'} {...(start ? { backFallback: '/' } : { backHref: '/' })} />
        {data.unavailable ? (
          // The render's third frame: one red notice, Try again, and no field to search a scan that was not read.
          <>
            <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
            <TryAgain />
            <SourceLine source="Scores: the latest scan" />
          </>
        ) : (
          <ComparisonLab key={start ?? 'own'} data={data} start={start} companies={filed?.companies} unread={filed?.unread} places={places} />
        )}
      </div>
    </AppShell>
  );
}
