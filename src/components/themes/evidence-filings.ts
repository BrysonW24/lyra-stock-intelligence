import { after } from 'next/server';
import { localDayIso } from '@/lib/local-day';
import { savedZone } from '@/lib/local-day-server';
import { withTimeout } from '@/lib/sec/filing-summaries';
import { keptThemeFilings, readThemeFilings } from '@/lib/sec/theme-filings-live';
import { filingQuestions, type FilingQuestions } from '@/lib/theme-filings';
import { getThemeCompanies, type ThemeCompany } from '@/lib/world-radar';

/** What is kept answers at once or not at all: a slow store costs the filings' questions, never the page. */
const READ_MS = 1_500;

/**
 * What new SEC filings put in question for these companies, from the lists already kept. Null when none was read. Never
 * throws. When some lists are due, they are read from SEC once the page has answered, for the next view.
 */
export async function readFilingQuestions(companies: readonly ThemeCompany[]): Promise<FilingQuestions | null> {
  try {
    const [zone, { kept, due }] = await Promise.all([savedZone(), withTimeout(keptThemeFilings(companies.map(({ symbol }) => symbol)), READ_MS)]);
    if (due) readAfterwards();
    return kept && filingQuestions(companies, kept, localDayIso(new Date(kept.readAt), zone), localDayIso(new Date(), zone));
  } catch {
    return null;
  }
}

/** Every theme's companies, whichever page asked, so one theme's view never leaves the others behind. */
function readAfterwards() {
  try {
    after(() => readThemeFilings(getThemeCompanies().map(({ symbol }) => symbol)).catch(() => undefined));
  } catch {
    // Outside a request (a render in a test) there is no "after": the next view reads them.
  }
}
