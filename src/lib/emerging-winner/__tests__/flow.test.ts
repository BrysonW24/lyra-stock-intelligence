import { expect, it, vi } from 'vitest';
import { buildInsiderFeed, readInsiderFeed } from '../flow';

const select = vi.hoisted(() => vi.fn());
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({ from: (table: string) => ({
    select: (cols: string) => {
      select(table, cols);
      const query = {
        order: () => query, eq: () => query,
        limit: () => ({ data: table === 'emerging_winner_runs'
          ? [{ id: 'test', started_at: '2026-12-08T21:00:00Z', candidate_count: 1 }]
          : [{ symbol: 'TEST', filings: [], notRead: 1 }] }),
      };
      return query;
    },
  }) }),
}));

it('projects the stored Form 4 unread count as JSON and keeps a capped empty read distinct from a full check', async () => {
  const result = await readInsiderFeed();
  expect(select).toHaveBeenCalledWith('emerging_winner_predictions', 'symbol,filings:payload->insider_filings,notRead:payload->insider_filings_not_read');
  expect(result).toMatchObject({ status: 'ready', partial: true, covered: 0, notReadBySymbol: { TEST: 1 }, trades: [] });
});

it('withholds scan totals when fewer predictions arrived than candidates, including at the query limit', () => {
  const rows = Array.from({ length: 500 }, (_, i) => ({ symbol: `EX${i}`, filings: [], notRead: 0 }));
  expect(buildInsiderFeed('2026-12-08T21:00:00Z', 501, rows)).toMatchObject({ status: 'ready', partial: true, covered: 500 });
  expect(buildInsiderFeed('2026-12-08T21:00:00Z', 500, rows)).toMatchObject({ status: 'ready', partial: false, covered: 500 });
});

const scanned = '2026-12-08T21:00:00Z';
const buy = { date: '2026-12-02', side: 'buy', shares: 100, price_usd: 10, value_usd: 1000 };
const sale = { ...buy, side: 'sell', shares: 900, value_usd: 9000 };
const form = {
  filed: '2026-12-03', read_at: scanned, company: 'Fictional Instruments',
  url: 'https://www.sec.gov/Archives/edgar/data/42/100/ownership.xml', transactions: [buy],
};
const other = { ...form, url: form.url.replace('/100/', '/200/') };
const row = (symbol: string, filings: unknown[]) => ({ symbol, notRead: 0, filings });

it('counts an exact duplicate document once while retaining repeated lots and both sides inside it', () => {
  const multi = { ...form, transactions: [buy, buy, sale] };
  const repeated = row('TEST', [multi, structuredClone(multi)]);
  const result = buildInsiderFeed(scanned, 1, [repeated, structuredClone(repeated)]);
  expect(result).toMatchObject({ status: 'ready', partial: false, covered: 1, trades: [buy, buy, sale] });
});

it.each([false, true])('quarantines both issuers for a shared URL and keeps unrelated documents (reverse %s)', (reverse) => {
  const input = [row('TEST', [form, other]), row('ELSE', [form])];
  const result = buildInsiderFeed(scanned, 2, reverse ? input.reverse() : input);
  expect(result).toMatchObject({
    status: 'ready', partial: true, covered: 0, notReadBySymbol: { TEST: null, ELSE: null },
    trades: [{ symbol: 'TEST', url: other.url }],
  });
});

it.each([false, true])('never revives a conflicting document through a third copy (reverse %s)', (reverse) => {
  for (const changed of [
    { ...form, transactions: [sale] },
    { ...form, transactions: [{ ...buy, price_usd: 11, value_usd: 1100 }] },
    { ...form, company: 'Another Issuer' },
    { ...form, filed: '2026-10-01' },
    { ...form, transactions: null },
  ]) {
    const filings = reverse ? [changed, form, form] : [form, changed, form];
    expect(buildInsiderFeed(scanned, 1, [row('TEST', filings)])).toMatchObject({
      status: 'ready', partial: true, covered: 0, notReadBySymbol: { TEST: null }, trades: [],
    });
  }
});

it.each([false, true])('only retains agreeing lines of a disputed form, at their common multiplicity (reverse %s)', (reverse) => {
  const copies = [{ ...form, transactions: [buy, buy, sale] }, { ...form, transactions: [buy, { ...sale, shares: 0 }] }];
  const result = buildInsiderFeed(scanned, 1, [row('TEST', reverse ? copies.reverse() : copies)]);
  expect(result).toMatchObject({ status: 'ready', partial: true, covered: 0, trades: [buy] });
});

it.each([false, true])('keeps agreed lots without claiming optional details missing on one copy (reverse %s)', (reverse) => {
  const named = { ...form, role: { kind: 'director' }, transactions: [buy, buy, sale] };
  for (const missing of ['company', 'role'] as const) {
    const legacy = { ...named, [missing]: undefined };
    const copies = reverse ? [legacy, named] : [named, legacy];
    const result = buildInsiderFeed(scanned, 1, [row('TEST', copies)]);
    expect(result).toMatchObject({ status: 'ready', partial: true, covered: 0, notReadBySymbol: { TEST: null }, trades: [buy, buy, sale] });
    if (result.status === 'ready') for (const line of result.trades) expect(line[missing]).toBeUndefined();
    const conflict = { ...named, [missing]: missing === 'company' ? 'Different issuer' : { kind: 'officer' } };
    expect(buildInsiderFeed(scanned, 1, [row('TEST', [...copies, conflict])])).toMatchObject({ partial: true, trades: [] });
  }
});
