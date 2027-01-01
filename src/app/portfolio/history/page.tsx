import { AppShell } from '@/components/AppShell';
import { AllChangesView } from '@/components/portfolio/AllChangesView';
import { getDashboardData } from '@/lib/data';

export const metadata = { title: 'All changes' };

export default async function AllChangesPage() {
  const data = await getDashboardData();
  return (
    <AppShell data={data}>
      <AllChangesView account={data.mode === 'supabase' && !data.lookAround} />
    </AppShell>
  );
}
