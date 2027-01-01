import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { PageHeader } from '@/components/ScreenKitForms';
import { WayGuide } from '@/components/education/WayGuide';
import { getDashboardData } from '@/lib/data';
import { namedWay } from '@/lib/ways-to-invest';

type Props = { params: Promise<{ way: string }> };

export async function generateMetadata({ params }: Props) {
  return { title: namedWay((await params).way)?.name ?? 'Guide not found' };
}

/** One full guide, opened from Explore under Learn or from Guides (learn-ways-to-invest-v4.html). */
export default async function WayPage({ params }: Props) {
  const way = namedWay((await params).way);
  if (!way) notFound();
  const data = await getDashboardData();
  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto grid max-w-xl grid-cols-[minmax(0,1fr)] gap-[12px] pb-28 xl:pb-6">
        <PageHeader title={way.name} sub={way.short} backFallback="/education" />
        <WayGuide way={way} />
      </div>
    </AppShell>
  );
}
