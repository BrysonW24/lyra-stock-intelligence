/**
 * The score itself, on made-up filings, in every run. With FILING_LABELS_FOLDER set to what fifty.py saved (the
 * hand-started Fifty Filings job), the real filings are scored too and score.json is written beside them.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/cache', () => ({ cacheGet: async () => null, cacheSet: async () => undefined }));

import { byForm, scoreFiling, type Check, type Label, type Saved } from './score';

const LABELS = (JSON.parse(readFileSync(path.resolve(__dirname, '../../workers/filing_compare/labels.json'), 'utf8')) as { filings: Label[] }).filings;

const saved = (more: Partial<Saved>): Saved => ({ id: 1, cik: 77, accession: '0000000077-26-000001', form: '4', filed: '2026-12-02', period: '2026-12-01', accepted_at: '', document: 'own.xml', items: '', ...more });
const label = (more: Partial<Label>): Label => ({ id: 1, accession: '0000000077-26-000001', form: '4', filed_on: '2026-12-02', period: '2026-12-01', ...more });
const line = (code: string, direction: string, shares: string, price: string) => ({ table: 'I', trade_date: '2026-12-01', transaction_code: code, acquired_or_disposed: direction, shares, price });
const xml = (code: string, direction: string, shares: string, price: string) => `<ownershipDocument><rptOwnerCik>5</rptOwnerCik><nonDerivativeTransaction><transactionDate><value>2026-12-01</value></transactionDate>
  <transactionCode>${code}</transactionCode><transactionShares><value>${shares}</value></transactionShares><transactionPricePerShare><value>${price}</value></transactionPricePerShare>
  <transactionAcquiredDisposedCode><value>${direction}</value></transactionAcquiredDisposedCode></nonDerivativeTransaction></ownershipDocument>`;
const wrong = (checks: Check[]) => checks.filter(({ right }) => !right).map(({ field }) => field);

describe('scoring one filing', () => {
  it('reads an insider form and marks a wrong share count wrong', async () => {
    const files = { document: xml('P', 'A', '1200', '10.004') };
    expect(wrong(await scoreFiling(label({ lines: [line('P', 'A', '1,200', '10.00')] }), saved({}), files))).toEqual([]);
    expect(wrong(await scoreFiling(label({ lines: [line('P', 'A', '1,300', '10.00')] }), saved({}), files))).toEqual(['purchases and sales']);
    expect(wrong(await scoreFiling(label({ lines: [line('A', 'A', '1,200', '10.00')] }), saved({}), files))).toEqual(['purchases and sales', 'other codes']);
  });

  it('wants a corrected trade held back', async () => {
    const original = saved({ accession: '0000000077-26-000000', filed: '2026-06-02' });
    const amended = label({ form: '4/A', lines: [line('A', 'A', '402', '0')] });
    const checks = await scoreFiling(amended, saved({ form: '4/A', original }), { document: xml('A', 'A', '402', '0'), original: xml('S', 'D', '402', '0') });
    expect(checks).toMatchObject([{ said: 'held back', lyra: 'held back', right: true }]);
  });

  it('reads a year’s figures in dollars, and wants none for another currency', async () => {
    const row = (val: number, year: number) => ({ start: `${year}-01-01`, end: `${year}-12-31`, val, filed: '2026-02-01', form: '10-K', fp: 'FY', accn: '0000000077-26-000001' });
    const facts = { facts: { 'us-gaap': { Revenues: { units: { USD: [row(200e6, 2025), row(100e6, 2024)] } }, NetIncomeLoss: { units: { USD: [row(-5e6, 2025)] } } } } };
    const report = saved({ form: '10-K', filed: '2026-02-01', period: '2025-12-31', document: 'k.htm' });
    const said = label({ form: '10-K', filed_on: '2026-02-01', period: '2025-12-31', currency: 'USD', figures_are_in: 'millions', revenue: '200', revenue_year_earlier: '100', net_income: '-5', net_income_year_earlier: '3' });
    expect((await scoreFiling(said, report, { document: '', facts })).map(({ field, right }) => [field, right])).toEqual([
      ['filing day and period', true], ['revenue', true], ['revenue a year earlier', true], ['net income', true],
    ]);
    expect(wrong(await scoreFiling({ ...said, revenue: '201' }, report, { document: '', facts }))).toEqual(['revenue']);
    expect(wrong(await scoreFiling({ ...said, currency: 'EUR' }, report, { document: '', facts }))).toEqual(['revenue', 'revenue a year earlier', 'net income']);
  });

  it('counts a filing right only when every part of it is', () => {
    const check = (id: number, right: boolean): Check => ({ id, form: '4', field: 'x', said: '', lyra: '', right });
    expect(byForm([check(1, true), check(1, false), check(2, true)])).toEqual([{ form: '4', filings: 2, allRight: 1, checks: 3, right: 2 }]);
  });
});

const folder = process.env.FILING_LABELS_FOLDER;

it.runIf(folder)('scores the real filings', async () => {
  const picks = JSON.parse(readFileSync(path.join(folder!, 'picks.json'), 'utf8')) as (Saved & { state: string })[];
  const checks: Check[] = [];
  const missing: number[] = [];
  for (const each of LABELS) {
    const pick = picks.find(({ id }) => id === each.id);
    if (pick?.state !== 'saved') {
      missing.push(each.id);
      continue;
    }
    const place = path.join(folder!, 'documents', `${String(each.id).padStart(2, '0')}-${each.accession}`);
    const facts = path.join(folder!, 'companyfacts', `${pick.cik}.json`);
    const original = path.join(place, 'original.xml');
    checks.push(...await scoreFiling(each, pick, {
      document: readFileSync(path.join(place, pick.document.split('/').at(-1)!), 'utf8'),
      ...(existsSync(original) ? { original: readFileSync(original, 'utf8') } : {}),
      ...(existsSync(facts) ? { facts: JSON.parse(readFileSync(facts, 'utf8')) } : {}),
    }));
  }
  const score = { labelled: LABELS.length, missing, byForm: byForm(checks), different: checks.filter(({ right }) => !right), checks };
  writeFileSync(path.join(folder!, 'score.json'), JSON.stringify(score, null, 2));
  // A difference is a finding to look up on SEC's page, not a failure of this run. A filing that was not read is.
  console.log(score.byForm.map((row) => `${row.form}: ${row.allRight} of ${row.filings} filings all right, ${row.right} of ${row.checks} checks`).join('\n'));
  console.log(`different: ${score.different.map(({ id, field }) => `${id} ${field}`).join('; ') || 'none'}`);
  expect(missing).toEqual([]);
}, 300_000);
