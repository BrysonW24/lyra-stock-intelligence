import { notFound } from 'next/navigation';
import { AppShell } from '@/components/AppShell';
import { LinkedRecordView } from '@/components/portfolio/LinkedHoldingsView';
import { getDashboardData } from '@/lib/data';
import { isOldRecord, linkRecords, recordSlug } from '@/lib/findings/holding-links';
import { supplyRecords } from '@/lib/findings/supply-records';
import { localDayIso } from '@/lib/local-day';

type Params = { params: Promise<{ record: string }> };

/** The newest record of that supply, with every other one. */
async function read(params: Params['params']) {
  const { record: slug } = await params;
  const day = localDayIso(new Date());
  const records = supplyRecords(day);
  return { day, records, record: records.find((each) => recordSlug(each) === slug) };
}

export async function generateMetadata({ params }: Params) {
  const { record } = await read(params);
  return { title: record ? `${record.supplier} to ${record.customer}` : 'Supply record' };
}

export default async function LinkedRecordPage({ params }: Params) {
  const { day, records, record } = await read(params);
  if (!record) notFound();
  const data = await getDashboardData();
  return (
    <AppShell data={data}>
      <LinkedRecordView data={data} record={record} records={linkRecords(records)} old={isOldRecord(record.published, day)} />
    </AppShell>
  );
}
