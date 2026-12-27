import { AppShell } from '@/components/AppShell';
import { Notice, SourceLine } from '@/components/ScreenKit';
import { PageHeader } from '@/components/ScreenKitForms';
import { TryAgain } from '@/components/TryAgain';
import { ComparisonLab } from '@/components/comparison/ComparisonLab';
import { getDashboardData } from '@/lib/data';

export const metadata = { title: 'Compare names' };

export default async function ComparisonPage() {
  const data = await getDashboardData();

  return (
    <AppShell data={data}>
      {/* explore-comparison-v3.html: one column on a phone; from 1280 the names and the chart with both tables beside them. */}
      <div className="mx-auto max-w-3xl space-y-[12px] pb-28 xl:max-w-[1160px] xl:pb-6">
        <PageHeader title="Compare names" sub={data.unavailable ? 'Could not load' : 'Up to six names, side by side'} backHref="/" />
        {data.unavailable ? (
          // The render's third frame: one red notice, Try again, and no field to search a scan that was not read.
          <>
            <Notice kind="trouble" headline="This page did not load." lines={['Nothing is shown rather than something out of date.']} />
            <TryAgain />
            <SourceLine source="Scores: the latest scan" />
          </>
        ) : (
          <ComparisonLab data={data} />
        )}
      </div>
    </AppShell>
  );
}
