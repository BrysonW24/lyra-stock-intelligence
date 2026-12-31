import { AppShell } from '@/components/AppShell';
import { NewEvidence } from '@/components/themes/NewEvidence';
import { readEvidenceIndustries } from '@/components/themes/evidence-industries';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { getThemeCompanies } from '@/lib/world-radar';

export const metadata = { title: 'New evidence' };

export default async function NewEvidencePage() {
  // Not waited for: the week shows at once, and only By industry needs it.
  const industries = readEvidenceIndustries(getThemeCompanies().map(({ symbol }) => symbol));
  const [data, zone] = await Promise.all([getDashboardData(), savedZone()]);
  return (
    <AppShell data={data}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <NewEvidence today={localDayIso(new Date(), zone)} industries={industries} />
      </div>
    </AppShell>
  );
}
