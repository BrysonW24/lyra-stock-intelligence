import { expect, it, vi } from 'vitest';
import { distinctAwards } from '@/lib/award-identity';
import { totalOf, winnersOf } from '@/components/gov/award-figures';
import { fetchLiveGovAwardsUncached, fetchAwardsForRecipient, type FetchImpl } from '@/lib/ingestion/usaspending';

vi.mock('@/lib/world-radar', () => ({
  getSmallCapCompanies: () => ['PAR', 'SUB'].map(symbol => ({ symbol, name: 'Glint USA LLC', theme: 'power' })),
}));

const parent = { symbol: 'PAR', recipient: 'Glint USA LLC', theme: 'power' };
const child = { symbol: 'SUB', recipient: 'Glint USA LLC', theme: 'power' };
const base = { 'Recipient Name': 'Glint USA LLC', 'Recipient UEI': 'TEST00000001', 'Awarding Agency': 'Example Agency', 'Award ID': 'FA-01', 'Start Date': '2026-12-01' };
const read = (amount: number, link?: string) => {
  const fetchImpl: FetchImpl = async () => ({ ok: true, status: 200, json: async () => ({ results: [{ ...base, 'Award Amount': amount, ...(link ? { generated_internal_id: link } : {}) }] }) });
  return fetchAwardsForRecipient(amount === 100 ? parent : child, { fetchImpl, now: new Date('2026-12-20T00:00:00Z') });
};

it('keeps a zero amendment as evidence through separate recipient searches', async () => {
  // Individual recipient results are display-only. Only the multi-recipient reader
  // can compare unfiltered observations from the two separate searches.
  const pages = [[{ ...base, 'Award Amount': 100, generated_internal_id: 'CONT_AWD_1' }], [{ ...base, 'Award Amount': 0 }]];
  const fetchImpl: FetchImpl = async () => {
    const results = pages.shift();
    return { ok: true, status: 200, json: async () => ({ results }) };
  };
  const { awards: merged } = await fetchLiveGovAwardsUncached({ fetchImpl, now: new Date('2026-12-20T00:00:00Z') });
  expect(pages).toHaveLength(0);
  expect(merged).toHaveLength(1);
  expect(merged[0]?.amountIssue).toBe('conflict');
  expect(totalOf(merged)).toBeNull();
  expect(winnersOf(merged)).toEqual([]);
});

it('does not merge distinct linked provider records with the same award ID', async () => {
  const first = await read(100, 'CONT_AWD_1');
  const second = await read(125, 'CONT_AWD_2');
  expect(distinctAwards([...first, ...second])).toHaveLength(2);
});
