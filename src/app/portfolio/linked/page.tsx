import { AppShell } from '@/components/AppShell';
import { LinkedHoldingsView } from '@/components/portfolio/LinkedHoldingsView';
import { getDashboardData } from '@/lib/data';
import { linkRecords } from '@/lib/findings/holding-links';
import { supplyRecords } from '@/lib/findings/supply-records';
import { localDayIso } from '@/lib/local-day';

export const metadata = { title: 'Holdings that are linked' };

export default async function LinkedHoldingsPage() {
  const data = await getDashboardData();
  const records = supplyRecords(localDayIso(new Date()));
  return (
    <AppShell data={data}>
      <LinkedHoldingsView data={data} records={linkRecords(records)} checked={new Set(records.map(({ supplier, customer, url }) => `${supplier}|${customer}|${url}`)).size} />
    </AppShell>
  );
}
