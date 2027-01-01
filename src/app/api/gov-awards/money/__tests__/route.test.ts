import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resetCacheForTests } from '@/lib/cache';
import { moneyOf } from '@/lib/ingestion/award-record';
import { GET } from '../route';

/** The figures USAspending gave for this contract on 31 Dec 2026. */
const ID = 'CONT_AWD_80JSC024F0079_8000_80HQTR19D0010_8000';
const RECORD = {
  generated_unique_award_id: ID, total_obligation: 89_934_050, base_and_all_options: 122_244_000, total_outlay: 75_985_000,
  period_of_performance: { start_date: '2024-08-29', end_date: '2028-08-31', last_modified_date: '2026-12-01' },
};
const link = (id: string) => `https://www.usaspending.gov/award/${id}`;
const ask = (record: string) => GET(new NextRequest(`http://localhost/api/gov-awards/money?record=${encodeURIComponent(record)}`));
const source = vi.fn();

beforeEach(() => {
  resetCacheForTests();
  source.mockReset();
  vi.stubGlobal('fetch', source);
});
afterEach(() => vi.unstubAllGlobals());

describe("one contract's money", () => {
  it('gives what is committed, the ceiling, what is paid and the day it changed, and asks once', async () => {
    source.mockResolvedValue(Response.json(RECORD));
    const { money } = await (await ask(link(ID))).json();
    expect(money).toMatchObject({ committedUsd: 89_934_050, ceilingUsd: 122_244_000, paidUsd: 75_985_000, changedOn: '2026-12-01' });
    await ask(link(ID));
    expect(source).toHaveBeenCalledTimes(1);
    expect(source.mock.calls[0]![0]).toBe(`https://api.usaspending.gov/api/v2/awards/${ID}/`);
  });

  it.each([
    'https://www.usaspending.gov/', 'https://example.com/award/CONT_AWD_12345', link('ASST_NON_12345'), link('CONT_AWD_..%2F..%2Fsearch'), link('%E0%A4%A'), '',
  ])('asks nothing for a link that is not one contract: %s', async (record) => {
    expect((await ask(record)).status).toBe(400);
    expect(source).not.toHaveBeenCalled();
  });

  it('says a failed read failed, and tries again next time', async () => {
    source.mockResolvedValueOnce(new Response('', { status: 500 })).mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(Response.json(RECORD));
    expect((await ask(link(ID))).status).toBe(502);
    expect((await ask(link(ID))).status).toBe(502);
    expect((await ask(link(ID))).status).toBe(200);
  });

  it("takes no figure from another contract's record", async () => {
    source.mockResolvedValue(Response.json({ ...RECORD, generated_unique_award_id: 'CONT_AWD_OTHER' }));
    expect(await (await ask(link(ID))).json()).toEqual({ money: null });
  });

  it('keeps a missing figure missing, and no ceiling below what is committed', () => {
    const read = (extra: object) => moneyOf({ ...RECORD, ...extra }, ID, 'now')!;
    expect(read({ total_outlay: null }).paidUsd).toBeNull();
    expect(read({ total_outlay: 0 }).paidUsd).toBe(0);
    expect(read({ base_and_all_options: 80_000_000 }).ceilingUsd).toBeNull();
    expect(read({ base_and_all_options: 0, total_obligation: 0 }).ceilingUsd).toBeNull();
    expect(read({ period_of_performance: null }).changedOn).toBeNull();
  });
});
