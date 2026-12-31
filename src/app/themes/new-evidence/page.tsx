import { AppShell } from '@/components/AppShell';
import { NewEvidence } from '@/components/themes/NewEvidence';
import { readEvidenceIndustries } from '@/components/themes/evidence-industries';
import { getDashboardData } from '@/lib/data';
import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { withTimeout } from '@/lib/sec/filing-summaries';
import { keptFilingsFor } from '@/lib/sec/filings-live';
import { filingQuestions } from '@/lib/theme-filings';
import { getThemeCompanies } from '@/lib/world-radar';

export const metadata = { title: 'New evidence' };

/** What is kept answers at once or not at all: a slow store costs the filings' questions, never the page. */
const FILINGS_MS = 1_500;

export default async function NewEvidencePage() {
  // Not waited for: the week shows at once, and only By industry needs it.
  const companies = getThemeCompanies();
  const symbols = companies.map(({ symbol }) => symbol);
  const industries = readEvidenceIndustries(symbols);
  const [data, zone, kept] = await Promise.all([getDashboardData(), savedZone(), withTimeout(keptFilingsFor(symbols), FILINGS_MS).catch(() => null)]);
  const today = localDayIso(new Date(), zone);
  return (
    <AppShell data={data}>
      <div className="grid min-w-0 grid-cols-1 gap-[12px] pb-28 xl:pb-6">
        <NewEvidence today={today} industries={industries} filings={kept && filingQuestions(companies, kept, localDayIso(new Date(kept.readAt), zone), today)} />
      </div>
    </AppShell>
  );
}
