/**
 * A theme's companies by their own yearly accounts: how fast sales grew and how much of them was left as profit. Every
 * figure is one Lyra already keeps from a company's SEC filing. Nothing here asks SEC, and nothing is worked out for a
 * company whose filing does not give it: it is named, with the reason.
 */
import { filingMargins } from '@/components/fundamentals/company-figures';
import { listedAbroad } from '@/components/themes/listed-abroad';
import { localDayIso } from '@/lib/local-day';
import { keptCompaniesOrThrow, type CompanyReading } from '@/lib/sec/read';

export type Measure = 'growth' | 'profit';

export interface AccountRow {
  symbol: string;
  name: string;
  /** The last day of the full year both figures are for, YYYY-MM-DD. */
  yearTo: string;
  /** Percent, against the year before. Null when the filing does not give both years. */
  growth: number | null;
  /**
   * Operating profit as a percent of sales, both from one filing. Not the year's final profit: that can hold a part of the
   * company that was sold, which its sales leave out, so the two cannot be divided (`AnnualFigures.netIncome`).
   */
  profit: number | null;
}

export interface NoFigures {
  symbol: string;
  name: string;
  kind: 'elsewhere' | 'thin' | 'unread';
  why: string;
}

export interface ThemeAccounts {
  /** Every company in the theme: the rows and the ones with no figures add up to it. */
  total: number;
  rows: AccountRow[];
  missing: NoFigures[];
  /** The days the rows' figures were read from SEC, first and last. Null when there are no rows. */
  read: { from: string; to: string } | null;
}

type Named = { symbol: string; name: string };
const known = (value: number | null) => (value !== null && Number.isFinite(value) ? value : null);

/** Sets what is kept beside the theme's list. `kept` is as `keptCompanies` gives it: null is not with SEC, undefined is not read. */
export function themeAccounts(companies: readonly Named[], kept: Record<string, CompanyReading | null | undefined>): ThemeAccounts {
  const rows: AccountRow[] = [];
  const missing: NoFigures[] = [];
  const days: string[] = [];
  for (const { symbol, name } of companies) {
    const reading = kept[symbol];
    const without = (kind: NoFigures['kind'], why: string) => missing.push({ symbol, name, kind, why });
    if (reading === null) {
      without('elsewhere', `Listed in ${listedAbroad(symbol)?.place ?? 'another country'}, not read from SEC`);
    } else if (!reading) {
      without('unread', 'No accounts read in the last seven days');
    } else if (reading.unclear) {
      without('thin', 'SEC records do not point to one company');
    } else if (!reading.figures) {
      without('thin', 'No recent full year in US dollars');
    } else {
      const { figures } = reading;
      const [growth, profit] = [known(figures.revenueGrowth), known(filingMargins({ figures }).operating)];
      if (growth === null && profit === null) {
        without('thin', 'Its yearly report gives neither figure');
        continue;
      }
      rows.push({ symbol, name, yearTo: figures.periodEnd, growth, profit });
      days.push(localDayIso(new Date(reading.readAt)));
    }
  }
  days.sort();
  return { total: companies.length, rows, missing, read: days.length ? { from: days[0]!, to: days.at(-1)! } : null };
}

/** Null when what is kept could not be read just now, which is not the same as nothing kept. */
export async function readThemeAccounts(companies: readonly Named[], now = new Date()): Promise<ThemeAccounts | null> {
  try {
    return themeAccounts(companies, await keptCompaniesOrThrow(companies.map(({ symbol }) => symbol), now.getTime()));
  } catch {
    return null;
  }
}
