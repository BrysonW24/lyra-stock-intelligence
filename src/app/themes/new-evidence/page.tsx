import { AppShell } from '@/components/AppShell';
import { NewEvidence } from '@/components/themes/NewEvidence';
import { readFilingQuestions } from '@/components/themes/evidence-filings';
import { readEvidenceIndustries } from '@/components/themes/evidence-industries';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { getThemeCompanies } from '@/lib/world-radar';

export const metadata = { title: 'New evidence' };
/** Room to finish reading SEC after the page has answered. */
export const maxDuration = 60;

export default async function NewEvidencePage() {
  const companies = getThemeCompanies();
  // Not waited for: the week shows at once, and only By industry needs it.
  const industries = readEvidenceIndustries(companies.map(({ symbol }) => symbol));
  const [data, zone, filings] = await Promise.all([getDashboardData(), savedZone(), readFilingQuestions(companies)]);
  return (
    <AppShell data={data}>
      <div data-follows-text className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <NewEvidence today={localDayIso(new Date(), zone)} industries={industries} filings={filings} />
      </div>
    </AppShell>
  );
}
