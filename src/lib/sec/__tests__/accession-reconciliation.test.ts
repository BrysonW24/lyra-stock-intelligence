import { strict as assert } from 'node:assert';
import { it, vi } from 'vitest';
import { reachedIndex } from '../filing-index';
import { recentFilings } from '../filings-live';
import { readForm4FromSec } from '../form4';

vi.mock('@/lib/cache', () => ({ cacheGet: async () => null, cacheSet: async () => undefined }));

const nowMs = Date.parse('2026-12-13T00:00:00Z');
const accession = (n: number) => '0000000077-26-' + String(n).padStart(6, '0');
const form = (n: number) => ({
  accessionNumber: accession(n), form: '4', filingDate: '2026-12-03', reportDate: '2026-08-01', primaryDocument: 'own.xml',
});
type Row = ReturnType<typeof form>;
function submissions(rows: Row[]) {
  const column = (key: keyof Row) => rows.map((r) => r[key]);
  return { cik: 77, tickers: ['TEST'], filings: { files: [], recent: {
    accessionNumber: column('accessionNumber'), form: column('form'), filingDate: column('filingDate'),
    reportDate: column('reportDate'), primaryDocument: column('primaryDocument'),
  } } };
}

it('withholds disputed amendment links before date filtering and preserves the other amendment', () => {
  const original = { ...form(1), form: '10-Q', filingDate: '2026-11-20', reportDate: '2026-09-30', primaryDocument: 'q.htm' };
  const amendment = { ...original, form: '10-Q/A', filingDate: '2026-12-03', accessionNumber: accession(2) };
  const separate = { ...amendment, accessionNumber: accession(3) };
  for (const conflict of [
    { ...amendment, reportDate: '2026-06-30' },
    { ...amendment, reportDate: '2022-06-30', filingDate: '2022-08-01' },
    { ...amendment, reportDate: '2026-12-31', filingDate: '2027-01-05' },
  ]) {
    const rows = [original, amendment, conflict, separate, amendment];
    for (const order of [rows, [...rows].reverse()]) {
      const index = reachedIndex(submissions(order), nowMs);
      assert.equal(index.reach, null);
      assert.deepEqual(index.filings.map((r) => r.accession), [accession(3), accession(1)]);
      assert.equal(index.filings[0]?.amends, accession(1));
      assert.deepEqual(index.filings[1]?.amendedBy, [accession(3)]);
    }
  }
});

it('still withholds conflicting originals from the recent list and keeps a separate same-day report', () => {
  const original = { ...form(1), form: '10-Q', primaryDocument: 'q.htm' };
  const separate = { ...original, accessionNumber: accession(2) };
  const rows = [original, { ...original, form: '10-Q/A' }, separate, separate];
  const recent = recentFilings('TEST', 77, submissions(rows), nowMs, new Date(nowMs).toISOString());
  assert.deepEqual(recent.map((r) => r.accession), [accession(2)]);
});

const lot = (day: string) => '<nonDerivativeTransaction><transactionDate><value>' + day + '</value></transactionDate>' +
  '<transactionCode>P</transactionCode><transactionShares>2</transactionShares><transactionPricePerShare>10</transactionPricePerShare>' +
  '<transactionAcquiredDisposedCode>A</transactionAcquiredDisposedCode></nonDerivativeTransaction>';

async function read(rows: Row[], xml = lot('2026-08-01') + lot('2026-08-01')) {
  const docs: string[] = [];
  const fetchImpl: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('company_tickers.json')) return Response.json({ 0: { ticker: 'TEST', cik_str: 77 } });
    if (url.includes('/submissions/')) return Response.json(submissions(rows));
    docs.push(url);
    return new Response('<ownershipDocument>' + xml + '</ownershipDocument>');
  };
  const result = await readForm4FromSec('TEST', { nowMs, spacingMs: 0, fetchImpl });
  return { result, docs };
}

it('reads each distinct accession once, preserving repeated lots and late filings', async () => {
  const { result, docs } = await read([form(4), form(4), form(5)]);
  assert.equal(docs.length, 2);
  assert.equal(new Set(docs).size, 2);
  assert.equal(result.status, 'available');
  assert.equal(result.filingsInWindow, 2);
  assert.equal(result.notRead, 0);
  assert.deepEqual(result.filings.map((r) => r.filed), ['2026-12-03', '2026-12-03']);
  assert.deepEqual(result.filings.flatMap((r) => r.transactions.map((t) => t.date)), Array(4).fill('2026-08-01'));
});

it('counts a disputed Form 4 once as unchecked without requesting it or losing its neighbour', async () => {
  for (const conflict of [
    { ...form(4), filingDate: '2026-12-04' },
    { ...form(4), filingDate: '2026-08-02' },
    { ...form(4), form: '4/A', reportDate: '2026-07-31' },
    { ...form(4), reportDate: '2026-07-31' },
  ]) {
    const rows = [form(4), conflict, form(4), form(5)];
    for (const order of [rows, [...rows].reverse()]) {
      const { result, docs } = await read(order);
      assert.deepEqual(docs, ['https://www.sec.gov/Archives/edgar/data/77/000000007726000005/own.xml']);
      assert.equal(result.status, 'available');
      assert.equal(result.filingsInWindow, 2);
      assert.equal(result.notRead, 1);
      assert.deepEqual(result.filings.map((r) => r.url), docs);
    }
  }
  const only = await read([form(4), { ...form(4), filingDate: '2026-12-04' }]);
  assert.equal(only.result.status, 'unavailable');
  assert.deepEqual(only.docs, []);
});

it('keeps a delayed trade but withholds a trade dated after filing and marks coverage incomplete', async () => {
  const { result } = await read([form(4)], lot('2026-12-10') + lot('2026-08-01'));
  assert.equal(result.status, 'available');
  assert.deepEqual(result.filings[0]?.transactions.map((t) => t.date), ['2026-08-01']);
  assert.equal(result.notRead, 1);
});
