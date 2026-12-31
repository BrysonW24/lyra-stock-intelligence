import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { withTimeout } from '@/lib/sec/filing-summaries';
import { keptFilingsFor } from '@/lib/sec/filings-live';
import { filingQuestions, type FilingQuestions } from '@/lib/theme-filings';
import type { ThemeCompany } from '@/lib/world-radar';

/** What is kept answers at once or not at all: a slow store costs the filings' questions, never the page. */
const READ_MS = 1_500;

/** What the kept SEC filings put in question for these companies, asking SEC nothing. Null when none was read. Never throws. */
export async function readFilingQuestions(companies: readonly ThemeCompany[]): Promise<FilingQuestions | null> {
  try {
    const [zone, kept] = await Promise.all([savedZone(), withTimeout(keptFilingsFor(companies.map(({ symbol }) => symbol)), READ_MS)]);
    return kept && filingQuestions(companies, kept, localDayIso(new Date(kept.readAt), zone), localDayIso(new Date(), zone));
  } catch {
    return null;
  }
}
