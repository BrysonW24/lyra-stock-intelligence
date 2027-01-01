/**
 * From statement to price ratio, on thirty real company years. Each row is what the nightly job would keep on the day the
 * yearly report was filed; `tests/test_company_ratio_years.py` holds those rows to the job's own rules. Here the ratio the app
 * makes of a row is set against the profit and shares the company printed. The price is made up: any price proves the sum.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';

vi.mock('@/lib/cache', () => ({ cacheGet: async () => null, cacheSet: async () => undefined }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));

import { figuresAt, type CompanyValueRow } from '@/lib/sec/company-value';
import { PRINTED } from './fixtures/company-periods';

type Kept = Pick<CompanyValueRow, 'profit_usd' | 'profit_from' | 'profit_to' | 'diluted_shares'>;
const { companies } = JSON.parse(readFileSync(join(process.cwd(), 'tests/fixtures/company-ratio.facts.json'), 'utf8')) as {
  companies: { symbol: string; filed: Record<string, string>; rows: Record<string, Kept> }[];
};
const PRICE = 100;

const years = PRINTED.map((printed) => {
  const { filed, rows } = companies.find(({ symbol }) => symbol === printed.symbol)!;
  const readAt = `${filed[printed.periodEnd]!}T22:30:00Z`;
  const row: CompanyValueRow = {
    symbol: printed.symbol, read_at: readAt, price_at_read: PRICE, no_profit_reason: null, cover_shares: null, cover_on: null, no_value_reason: 'shares_not_known',
    ...rows[printed.periodEnd]!,
  };
  return { printed, ratio: figuresAt(PRICE, row, Date.parse(readAt)).pricePerDollarOfProfit };
});
/** AMD's yearly reports give the last quarter's own share count too, and the job keeps the newest. */
const byTheYear = years.filter(({ printed }) => printed.netIncome > 0 && printed.symbol !== 'AMD');
const name = ({ printed }: (typeof years)[number]) => `${printed.symbol} ${printed.periodEnd}`;

it('covers years with a profit and years with a loss', () => {
  expect(byTheYear).toHaveLength(16);
  expect(years.filter(({ printed }) => printed.netIncome <= 0)).toHaveLength(11);
});

it.each(byTheYear.map((year) => [name(year), year] as const))('%s: the ratio is the price over the printed profit a share', (_name, { printed, ratio }) => {
  // Shares are printed to the nearest million, and four rounded quarters can be a million away from the year's profit.
  expect(ratio.value).toBeGreaterThanOrEqual((PRICE * (printed.dilutedShares - 0.5)) / (printed.netIncome + 1));
  expect(ratio.value).toBeLessThanOrEqual((PRICE * (printed.dilutedShares + 0.5)) / (printed.netIncome - 1));
  expect(ratio.to).toBe(printed.periodEnd);
});

it.each([['2017-12-30', 1037], ['2018-12-29', 1079], ['2019-12-28', 1188]])('AMD %s: the ratio uses the last quarter\'s share count, %i million', (end, shares) => {
  const { printed, ratio } = years.find((year) => name(year) === `AMD ${end}`)!;
  expect(ratio.value).toBeCloseTo((PRICE * shares) / printed.netIncome, 6);
});

it.each(years.filter(({ printed }) => printed.netIncome <= 0).map((year) => [name(year), year] as const))('%s: a loss gives no ratio, and says so', (_name, { ratio }) => {
  expect(ratio).toMatchObject({ value: null, reason: 'loss' });
});
