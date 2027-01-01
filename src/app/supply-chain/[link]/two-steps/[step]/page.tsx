import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { linkPage } from '@/components/supply-chain/chain';
import { SupplyStepRecord } from '@/components/supply-chain/TwoSteps';
import { pathThrough } from '@/components/supply-chain/two-steps';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';

type Params = { params: Promise<{ link: string; step: string }> };

/** The record asked for: 1 is the supplier's, 2 the customer's. A step with no record, and anything else, is not a page. */
async function recordAt(params: Params['params']) {
  const { link, step } = await params;
  const path = linkPage(link) ? pathThrough(link, localDayIso(new Date())) : undefined;
  return { link, record: step === '1' ? path?.first : step === '2' ? path?.second : undefined };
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
      <div data-follows-text className="mx-auto max-w-3xl pb-28 xl:pb-6">
        <SupplyStepRecord link={link} record={record} />
      </div>
    </AppShell>
  );
}
