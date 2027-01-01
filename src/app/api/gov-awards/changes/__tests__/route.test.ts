import { readAwardChanges, readAwardMoney } from '@/lib/ingestion/award-record';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { GET } from '../route';

const ID = 'CONT_AWD_MADEUP1_9700_-NONE-_-NONE-';
const link = (id: string) => `https://www.usaspending.gov/award/${id}`;
const ask = (record: string) => GET(new NextRequest(`http://localhost/api/gov-awards/changes?record=${encodeURIComponent(record)}`));
/** In the shape USAspending publishes for this list. The figures are made up. */
const row = (action_date: string, modification_number: string, federal_action_obligation: number | null, action_type: string | null = null, action_type_description: string | null = null) => ({
  id: `CONT_TX_${modification_number}`, type: 'C', type_description: 'DELIVERY ORDER', action_date, action_type, action_type_description, modification_number,
  description: 'HTS MOTOR', federal_action_obligation, face_value_loan_guarantee: null, original_loan_subsidy_cost: null, cfda_number: null,
});
const ROWS = [row('2025-09-24', '0', 2_000_000), row('2025-12-12', 'P00001', 1_200_000, 'G', 'EXERCISE AN OPTION')];
const source = vi.fn();
/** USAspending: the contract's record, and its list of changes. */
function answers({ record = { generated_unique_award_id: ID, total_obligation: 3_200_000 }, results = ROWS, hasNext = false, listStatus = 200 }: { record?: object; results?: unknown; hasNext?: boolean; listStatus?: number } = {}) {
  source.mockImplementation(async (url: string) => (url.endsWith('/transactions/')
    ? Response.json({ results, page_metadata: { page: 1, next: hasNext ? 2 : null, previous: null, hasNext, hasPrevious: false } }, { status: listStatus })
    : Response.json(record)));
}

beforeEach(() => {
  resetCacheForTests();
  source.mockReset();
  vi.stubGlobal('fetch', source);
});
afterEach(() => vi.unstubAllGlobals());

describe("one contract's changes", () => {
  it('gives them oldest first beside what its record says is committed, and asks the source once', async () => {
    answers({ results: [...ROWS].reverse() });
    const { changes } = await (await ask(link(ID))).json();
    expect(changes.committedUsd).toBe(3_200_000);
    expect(changes.changes).toEqual([
      { day: '2025-09-24', number: '0', code: null, kind: null, words: 'HTS MOTOR', usd: 2_000_000 },
      { day: '2025-12-12', number: 'P00001', code: 'G', kind: 'EXERCISE AN OPTION', words: 'HTS MOTOR', usd: 1_200_000 },
    ]);
    await ask(link(ID));
    expect(source).toHaveBeenCalledTimes(2);
    const [url, init] = source.mock.calls.find(([address]) => String(address).endsWith('/transactions/'))!;
    expect(url).toBe('https://api.usaspending.gov/api/v2/transactions/');
    expect(JSON.parse(init.body)).toMatchObject({ award_id: ID, page: 1, limit: 5000 });
  });

  it.each(['https://www.usaspending.gov/', 'https://example.com/award/CONT_AWD_12345', link('ASST_NON_12345'), ''])('asks nothing for a link that is not one contract: %s', async (record) => {
    expect((await ask(record)).status).toBe(400);
    expect(source).not.toHaveBeenCalled();
  });

  it.each([
    ['the list failed', { listStatus: 500 }],
    ['the list is empty, as a signed contract always has its signing', { results: [] }],
    ['there is more than one answer holds', { hasNext: true }],
    ['a row has no day', { results: [...ROWS, { ...ROWS[1], action_date: null }] }],
    ["the record is another contract's", { record: { generated_unique_award_id: 'CONT_AWD_OTHER', total_obligation: 3_200_000 } }],
    ['the record gives nothing committed', { record: { generated_unique_award_id: ID, total_obligation: null } }],
  ])('is a failed read, and is tried again next time, where %s', async (_case, given) => {
    answers(given);
    const failed = await ask(link(ID));
    expect([failed.status, await failed.json()]).toEqual([502, { changes: null }]);
    answers();
    expect((await ask(link(ID))).status).toBe(200);
  });
});

it('shows a confirmed reversal on the next detail read even if the previous balance is still cached', async () => {
  answers();
  expect((await readAwardMoney(ID))?.committedUsd).toBe(3_200_000);
  answers({ record: { generated_unique_award_id: ID, total_obligation: 0, base_and_all_options: 4_000_000 },
    results: [...ROWS, row('2026-01-01', 'P00002', -3_200_000)] });
  expect((await (await ask(link(ID))).json()).changes.committedUsd).toBe(0);
  expect(await readAwardMoney(ID)).toMatchObject({ committedUsd: 0, ceilingUsd: 4_000_000 });
  expect(source).toHaveBeenCalledTimes(3);
});

it('does not cache an incomplete history for six hours when a one-cent discrepancy is resolved', async () => {
  answers({ results: [ROWS[0], row('2025-12-12', 'P00001', 1_199_999.99)] });
  expect((await readAwardChanges(ID))?.changes[1]?.usd).toBe(1_199_999.99);
  answers();
  expect((await readAwardChanges(ID))?.changes[1]?.usd).toBe(1_200_000);
});

it('keeps a newer reconciled snapshot when an earlier detail request finishes late', async () => {
  let finish!: (value: Response) => void;
  const delayed = new Promise<Response>((resolve) => { finish = resolve; });
  const started = vi.fn(() => delayed);
  const earlier = readAwardMoney(ID, started);
  await vi.waitFor(() => expect(started).toHaveBeenCalledOnce());
  answers();
  expect((await readAwardChanges(ID))?.committedUsd).toBe(3_200_000);
  finish(Response.json({ generated_unique_award_id: ID, total_obligation: 2_000_000 }));
  expect((await earlier)?.committedUsd).toBe(3_200_000);
  expect((await readAwardMoney(ID))?.committedUsd).toBe(3_200_000);
  expect((await readAwardChanges(ID))?.committedUsd).toBe(3_200_000);
  expect(source).toHaveBeenCalledTimes(2);
});
