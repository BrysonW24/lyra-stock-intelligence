import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { linkPage } from '@/components/supply-chain/chain';
import { TwoSteps } from '@/components/supply-chain/TwoSteps';
import { knownIn, pathThrough } from '@/components/supply-chain/two-steps';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';
import { plainThemeName } from '@/lib/small-caps-view';

/** The tab is named for the link: "Two steps through Launch providers · Lyra". */
export async function generateMetadata({ params }: { params: Promise<{ link: string }> }) {
  const name = linkPage((await params).link)?.link.node.name;
  return { title: name ? `Two steps through ${name}` : 'Two steps' };
}

/** supply-two-steps-v3.html, second frame: who supplied a company at this link, and whom it supplies. */
export default async function TwoStepsPage({ params }: { params: Promise<{ link: string }> }) {
  const { link } = await params;
  const page = linkPage(link);
  const path = pathThrough(link, localDayIso(new Date()));
  if (!page || !path) notFound();
  const data = await getDashboardData();

  return (
    <AppShell data={data}>
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:pb-6">
        <TwoSteps link={link} theme={plainThemeName(page.theme.name)} path={path} known={knownIn(path)} />
      </div>
    </AppShell>
  );
}
