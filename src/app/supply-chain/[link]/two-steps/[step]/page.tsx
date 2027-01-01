import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { linkPage } from '@/components/supply-chain/chain';
import { SupplyStepRecord } from '@/components/supply-chain/TwoSteps';
import { pathThrough } from '@/components/supply-chain/two-steps';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';

type Params = { params: Promise<{ link: string; step: string }> };

/** The record asked for, 1 or 2. Anything else is not a page. */
async function recordAt(params: Params['params']) {
  const { link, step } = await params;
  const at = ['1', '2'].indexOf(step);
  return { link, record: at < 0 || !linkPage(link) ? undefined : pathThrough(link, localDayIso(new Date()))?.[at] };
}

export async function generateMetadata({ params }: Params) {
  const { record } = await recordAt(params);
  return { title: record ? `${record.supplier} to ${record.customer}` : 'Supply record' };
}

/** supply-two-steps-v3.html, third frame: the record behind one step. */
export default async function SupplyStepPage({ params }: Params) {
  const { link, record } = await recordAt(params);
  if (!record) notFound();
  const data = await getDashboardData();

  return (
    <AppShell data={data}>
      <div className="mx-auto max-w-3xl pb-28 xl:pb-6">
        <SupplyStepRecord link={link} record={record} />
      </div>
    </AppShell>
  );
}
