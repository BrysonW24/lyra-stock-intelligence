import { strict as assert } from 'node:assert';
import { it, vi } from 'vitest';
import { parseCompanyFacts, type AnnualFigures, type FactRow } from '@/lib/sec/parse';
import { addStoredResearch, companyLines } from '@/lib/ai/company-research-live';

vi.mock('@/lib/sec/read', () => ({ readSecCompany: async () => accounts }));
vi.mock('@/lib/sec/filings-live', () => ({ keptFilingIndex: async () => index }));
vi.mock('@/components/tickers/read-new', () => ({ readNewRows: async () => [] }));
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: async () => null }));
vi.mock('@/lib/intelligence-live', () => ({ getIntelligenceLive: async () => null }));
vi.mock('@/lib/news/company-news', () => ({ readCompanyNews: async () => null, withCompanyNews: () => ({ news: [], newsSource: 'none' }) }));
vi.mock('@/lib/fundamentals-live', () => ({ getTickerFundamentals: async () => null }));
vi.mock('@/lib/price-context-live', () => ({ getPriceContext: async () => null }));
vi.mock('@/lib/emerging-winner/insider-filings', () => ({ getInsiderFilingsKept: async () => null }));

const symbol = 'SYN';
const cik = 1234567;
const readAt = '2026-04-01T12:00:00Z';
const now = Date.parse(readAt);
const original = { accession: '0001234567-26-000001', form: '10-K', period: '2025-12-31', filed: '2026-02-02', doc: 'original.htm', acceptedAt: null };
const amendment = { ...original, accession: '0001234567-26-000002', form: '10-K/A', filed: '2026-03-02', doc: 'amended.htm' };
const index = { cik, readAt, filings: [original, amendment] };
const browse = 'https://www.sec.gov/edgar/browse/?CIK=1234567';
const archive = 'https://www.sec.gov/Archives/edgar/data/1234567/000123456726000002/amended.htm';

function usd(...rows: [typeof original, number][]) {
  return { units: { USD: rows.map(([report, val]): FactRow => ({
    start: '2025-01-01', end: report.period, filed: report.filed, form: report.form, accn: report.accession, fp: 'FY', val,
  })) } };
}

const initial = { Revenues: usd([original, 120]), GrossProfit: usd([original, 96]) };
const restated = { ...initial, SalesRevenueNet: usd([amendment, 110]) };
const parse = (tags: Record<string, ReturnType<typeof usd>>) => parseCompanyFacts({ facts: { 'us-gaap': tags } }, now)!;
const figures = parse({ ...restated, GrossProfit: usd([original, 96], [amendment, 44]), OperatingIncomeLoss: usd([amendment, 0]) });
const accounts = { symbol, name: 'Synthetic', readAt, cik, state: 'ok' as const, figures };

function annual(row: AnnualFigures, filingIndex: typeof index | null = index) {
  const source = { accounts: { ...accounts, figures: row }, filingIndex };
  return companyLines(symbol, now, source)[0]!;
}

it('links the smaller restatement across sales tags and preserves a zero operating margin', () => {
  assert.equal(figures.revenue, 110);
  assert.equal(figures.marginFiling?.accession, amendment.accession);
  const line = annual(figures);
  assert.match(line.more!.join(' '), /Annual gross margin 40% for year to 2025-12-31, filed 2026-03-02/);
  assert.match(line.more!.join(' '), /Annual operating margin 0%/);
  assert.equal(line.url, archive);
});

it('uses the issuer page for missing or mismatched filing records', () => {
  for (const report of [
    { ...amendment, accession: original.accession }, { ...amendment, filed: original.filed },
    { ...amendment, period: '2024-12-31' }, { ...amendment, form: '10-Q' }, { ...amendment, doc: '../other.htm' },
  ]) assert.equal(annual(figures, { ...index, filings: [report] }).url, browse);
  assert.equal(annual(figures, { ...index, cik: cik + 1 }).url, browse);
  assert.equal(annual(figures, null).url, browse);
});

it('keeps a separately filed numerator out of the amendment', () => {
  const row = parse(restated);
  assert.equal(row.marginFiling, undefined);
  const line = annual(row);
  assert.doesNotMatch(line.more!.join(' '), /Annual (gross|operating) margin/);
  assert.equal(line.url, browse);
});

it('rejects a stale cached margin proof for both text and link', () => {
  const line = annual({ ...figures, marginFiling: parse(initial).marginFiling });
  assert.match(line.more!.join(' '), /Annual revenue US\$110 for year to 2025-12-31, filed 2026-03-02/);
  assert.doesNotMatch(line.more!.join(' '), /Annual (gross|operating) margin/);
  assert.equal(line.url, browse);
});

it('does not link an original form as the amendment when the other fields agree', () => {
  assert.equal(annual(figures, { ...index, filings: [{ ...amendment, form: '10-K' }] }).url, browse);
});

const ask = (question = '') => addStoredResearch([{ symbol, lines: [] }], new Date(now), question);

it('passes the cached filing index to the annual line in a normal question', async () => {
  const result = await ask();
  assert.equal(result[0]!.lines[0]!.url, archive);
});

it('keeps dated rows and filing indexes distinct for questions about results', async () => {
  const result = await ask('What changed since results?');
  const lines = result[0]!.lines;
  assert.equal(lines[0]!.sinceResults, true);
  assert.match(lines[0]!.detail, /no recent dated results/);
  assert.equal(lines[1]!.url, archive);
});
