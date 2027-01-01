import { expect, it, vi } from 'vitest';
import { totalOf, winnersOf } from '@/components/gov/award-figures';
import { fetchLiveGovAwardsUncached, normaliseAward, resolveGovAwards, type FetchImpl } from '@/lib/ingestion/usaspending';

vi.mock('@/lib/world-radar', () => ({
  getSmallCapCompanies: () => [
    { name: 'Glint Holdings', symbol: 'PAR', theme: 'power' },
    { name: 'Glint USA', symbol: 'SUB', theme: 'power' },
  ],
}));
vi.mock('@/lib/cache', () => {
  const saved = new Map<string, string>();
  return {
    cacheGet: async (key: string) => JSON.parse(saved.get(key) ?? 'null'),
    cacheSet: async (key: string, value: unknown) => saved.set(key, JSON.stringify(value)),
  };
});

const row = (amount: number | undefined, path?: string, id = 'FA-01') => ({
  'Award ID': id, 'Awarding Agency': 'Test Agency', 'Recipient UEI': 'TEST00000001',
  'Recipient Name': 'Glint USA LLC', 'Award Amount': amount, generated_internal_id: path,
});
type Row = ReturnType<typeof row>;
const reply = (parent: Row[], child: Row[]): FetchImpl => async (_url, init) => {
  const [name] = JSON.parse(String(init.body)).filters.recipient_search_text;
  return { ok: true, status: 200, json: async () => ({ results: name === 'Glint Holdings' ? parent : child }) };
};
const a = row(100, 'A');
const b = row(200, 'B');
const zero = row(0);

it('withholds a shared positive amount disputed by a zero or negative from the other search', async () => {
  for (const revision of [zero, row(-50), row(0, 'A')]) {
    for (const fetchImpl of [reply([a], [revision]), reply([revision], [a])]) {
      const { awards } = await fetchLiveGovAwardsUncached({ fetchImpl });
      expect(awards).toHaveLength(1);
      expect(awards[0]).toMatchObject({
        amountUsd: null, amountIssue: 'conflict', tickers: [], source: { url: 'https://www.usaspending.gov/award/A' },
      });
      expect(totalOf(awards)).toBeNull();
      expect(winnersOf(awards)).toEqual([]);
    }
  }
});

it('keeps revision evidence through cache replay without promoting zero-only matches', async () => {
  let calls = 0;
  const respond = reply([a], [zero, row(0, 'NONE', 'OTHER')]);
  const fetchImpl: FetchImpl = (url, init) => { calls += 1; return respond(url, init); };
  for (let read = 0; read < 2; read += 1) {
    const result = await resolveGovAwards({ useCache: true, fetchImpl });
    expect(result).toMatchObject({ readStatus: 'complete', liveAwardCount: 1, recipientsWithAwards: 1 });
    expect(result.awards[0]?.amountIssue).toBe('conflict');
    expect(totalOf(result.awards)).toBeNull();
  }
  expect(calls).toBe(2);
});

it('distinguishes missing from zero, and a separate zero contract from an amendment', async () => {
  const entry = { symbol: 'SUB', recipient: 'Glint USA', theme: 'power' };
  expect(normaliseAward(zero, entry).amountUsd).toBe(0);
  expect(normaliseAward(row(undefined), entry).amountUsd).toBeNull();
  const empty = await resolveGovAwards({ fetchImpl: reply([zero], [row(undefined), row(-10)]) });
  expect(empty).toMatchObject({ source: 'none', liveAwardCount: 0, recipientsWithAwards: 0 });
  for (const other of [row(undefined), row(0, 'B'), { ...zero, 'Recipient UEI': 'TEST00000002' }]) {
    const result = await resolveGovAwards({ fetchImpl: reply([a], [other]) });
    expect(result.liveAwardCount).toBe(1);
    expect(totalOf(result.awards)).toBe(100);
  }
});

it('does not assign an unlinked zero to one of two distinct provider contracts', async () => {
  for (const fetchImpl of [reply([a], [b, zero]), reply([a, b], [zero])]) {
    const result = await resolveGovAwards({ fetchImpl });
    expect(result.liveAwardCount).toBe(2);
    expect(totalOf(result.awards)).toBe(300);
    expect(new Set(result.awards.map((award) => award.id)).size).toBe(2);
  }
  const mixed = await resolveGovAwards({ fetchImpl: reply([a, b], [row(125), zero]) });
  expect(mixed.liveAwardCount).toBe(3);
  expect(mixed.awards.filter((award) => award.amountIssue === 'unverified')).toHaveLength(1);
  expect(totalOf(mixed.awards)).toBe(300);
  const reversed = await resolveGovAwards({ fetchImpl: reply([row(125), row(0, 'A')], [b]) });
  expect(reversed.liveAwardCount).toBe(2);
  expect(reversed.awards[0]?.amountIssue).toBe('unverified');
  expect(totalOf(reversed.awards)).toBe(200);
});

it('uses revisions below the cap without admitting a different contract below it', async () => {
  const top = row(300, 'C', 'OTHER');
  const limited = (child: Row[]) => resolveGovAwards({ fetchImpl: reply([a], child), limit: 1 });
  const revised = await limited([top, zero]);
  expect(revised).toMatchObject({ liveAwardCount: 2, readStatus: 'complete' });
  expect(totalOf(revised.awards)).toBe(300);
  const clipped = await limited([top, row(125)]);
  expect(clipped).toMatchObject({ liveAwardCount: 2, readStatus: 'complete', foundCounts: { SUB: 2 } });
  expect(clipped.truncatedRecipients).toBeUndefined();
  expect(totalOf(clipped.awards)).toBe(300);
  const split = await limited([top, b, zero]);
  expect(split).toMatchObject({ liveAwardCount: 2, readStatus: 'complete', foundCounts: { SUB: 2 } });
  expect(split.truncatedRecipients).toBeUndefined();
  expect(totalOf(split.awards)).toBe(400);
});

it('counts a shared USD snapshot once and leaves an explicitly foreign amount out of the subtotal', async () => {
  const foreign = { ...row(80, 'OTHER', 'OTHER'), 'Currency Code': 'AUD' };
  const { awards } = await resolveGovAwards({ fetchImpl: reply([a, foreign], [a]) });
  expect(totalOf(awards)).toBe(100);
  expect(winnersOf(awards)).toEqual([]);
});
