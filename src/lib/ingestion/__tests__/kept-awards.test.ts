/**
 * USAspending is slow and sometimes silent. The page gets what is kept at once, waits a short time when nothing
 * is, and a read nobody answered never becomes "no contracts" or replaces the last good answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheGet, cacheSet, resetCacheForTests } from '@/lib/cache';
import { READ_RULES, resetGovAwardsForTests, resolveGovAwards, usaspendingWatchlist, type FetchImpl } from '../usaspending';
import lunr from './lunr-search-2027-01-01.json';

const HOUR = 3_600_000;
const all = usaspendingWatchlist();
const nameIn = (init: RequestInit) => (JSON.parse(String(init.body)).filters.recipient_search_text as string[])[0]!;
const reply = (name: string, amount: number) => ({
  ok: true, status: 200,
  json: async () => ({ results: [{ 'Award ID': 'A-1', 'Recipient Name': name, 'Awarding Agency': 'NASA', 'Award Amount': amount, 'Start Date': '2026-12-01', Description: 'Real returned row' }] }),
});
const answers = (amount = 5_000_000): FetchImpl => async (_url, init) => reply(nameIn(init), amount);
/** Never answers. Like the real thing, it ends only when the caller gives up. */
const silent: FetchImpl = (_url, init) => new Promise((_resolve, reject) => {
  init.signal!.addEventListener('abort', () => reject(new Error('This operation was aborted')));
});
const slow = (ms: number): FetchImpl => (url, init) => new Promise((resolve) => { setTimeout(() => void answers()(url, init).then(resolve), ms); });
const read = (fetchImpl: FetchImpl) => resolveGovAwards({ fetchImpl, useCache: true });
const at = () => new Date().toISOString();

beforeEach(() => {
  resetCacheForTests();
  resetGovAwardsForTests();
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-24T00:00:00Z'));
});
afterEach(() => { vi.useRealTimers(); });

/** Runs a read to its answer, and says how long the reader waited for it. */
async function waited(fetchImpl: FetchImpl) {
  const from = Date.now();
  const asking = read(fetchImpl).then((result) => ({ result, ms: Date.now() - from }));
  await vi.advanceTimersByTimeAsync(8_000);
  return asking;
}

describe('contracts from a slow source', () => {
  it('names a clipped search even after every company answered, including the kept and uncached paths', async () => {
    const clipped = all[0]!;
    const calls: number[] = [];
    const fetchImpl: FetchImpl = async (_url, init) => {
      calls.push(JSON.parse(String(init.body)).page);
      return {
        ok: true, status: 200,
        json: async () => ({ results: [], page_metadata: { hasNext: nameIn(init) === clipped.recipient } }),
      };
    };
    const expected = { recipientsSucceeded: all.length, readStatus: 'partial', truncatedRecipients: [clipped.symbol] };
    expect(await resolveGovAwards({ fetchImpl })).toMatchObject(expected);
    expect((await waited(fetchImpl)).result).toMatchObject(expected);
    expect(await read(fetchImpl)).toMatchObject(expected);
    expect(calls).toEqual(Array(2 * all.length).fill(1));
  });

  it('treats an unmarked full page conservatively and keeps verified hits within the award limit', async () => {
    const fetchImpl: FetchImpl = async (_url, init) => ({
      ok: true, status: 200,
      json: async () => ({ results: Array.from({ length: 60 }, (_, i) => ({
        'Award ID': 'ID-' + i, 'Recipient Name': i === 0 ? nameIn(init) : 'Other name', 'Award Amount': 500,
      })) }),
    });
    const result = await resolveGovAwards({ fetchImpl });
    expect(result.truncatedRecipients).toHaveLength(all.length);
    expect(result.awards).toHaveLength(all.length);
    const limited = await resolveGovAwards({ limit: 1, fetchImpl: async (_url, init) => ({
      ok: true, status: 200,
      json: async () => ({ page_metadata: { hasNext: false }, results: ['A', 'B'].map((id) => ({
        'Award ID': id, 'Recipient Name': nameIn(init), 'Award Amount': 100,
      })) }),
    }) });
    expect(limited.readStatus).toBe('complete');
    expect(limited.foundCounts).toEqual(Object.fromEntries(all.map(({ symbol }) => [symbol, 2])));
    expect(limited.awards).toHaveLength(all.length);
  });

  it('counts what a finished search found, kept and uncached, and gives no count for one that was cut short', async () => {
    const of = (cut: boolean): FetchImpl => async (_url, init) => ({
      ok: true, status: 200,
      json: async () => ({ page_metadata: { hasNext: cut }, results: Array.from({ length: nameIn(init) === all[0]!.recipient ? 48 : 1 }, (_, i) => ({
        'Award ID': `ID-${i}`, 'Recipient Name': nameIn(init), 'Award Amount': 500 - i,
      })) }),
    });
    const cut = await resolveGovAwards({ fetchImpl: of(true) });
    expect(cut).toMatchObject({ readStatus: 'partial', recipientsSucceeded: all.length });
    expect(cut.truncatedRecipients).toHaveLength(all.length);
    expect(cut.foundCounts).toBeUndefined();
    for (const whole of [await resolveGovAwards({ fetchImpl: of(false) }), (await waited(of(false))).result, await read(of(false))]) {
      expect(whole).toMatchObject({ readStatus: 'complete', foundCounts: { [all[0]!.symbol]: 48 } });
      expect(Object.keys(whole.foundCounts!)).toHaveLength(1);
      expect(whole.truncatedRecipients).toBeUndefined();
      expect(whole.awards.filter(({ tickers }) => tickers[0] === all[0]!.symbol)).toHaveLength(3);
    }
  });

  it('counts the contracts with nothing committed, once a record, and none for a search cut short or a disputed amount', async () => {
    const link = (id: string) => ({ 'Award ID': id, generated_internal_id: `CONT_AWD_${id}` });
    const of = (cut: boolean): FetchImpl => async (_url, init) => ({
      ok: true, status: 200,
      json: async () => ({ page_metadata: { hasNext: cut }, results: nameIn(init) !== all[0]!.recipient ? [] : [
        { ...link('PAID'), 'Award Amount': 500 }, { ...link('ARGUED'), 'Award Amount': 400 }, { ...link('ARGUED'), 'Award Amount': 0 },
        { ...link('NONE'), 'Award Amount': 0 }, { ...link('NONE'), 'Award Amount': 0 }, { ...link('BACK'), 'Award Amount': -20 }, { ...link('ABSENT') },
      ].map((row) => ({ ...row, 'Recipient Name': nameIn(init) })) }),
    });
    expect((await resolveGovAwards({ fetchImpl: of(true) })).emptyCounts).toBeUndefined();
    for (const whole of [await resolveGovAwards({ fetchImpl: of(false) }), (await waited(of(false))).result]) {
      expect(whole.emptyCounts).toEqual({ [all[0]!.symbol]: 2 });
      expect(whole.awards.every(({ amountUsd }) => amountUsd === null || amountUsd! > 0)).toBe(true);
    }
  });

  it('with nothing kept and no answer, says the read failed after eight seconds, never that there are none', async () => {
    const { result, ms } = await waited(silent);
    expect(ms).toBe(8_000);
    expect(result.readStatus).toBe('failed');
    expect(result.recipientsSucceeded).toBe(0);
    // The asking ends by itself, inside the route's minute.
    let ended = false;
    void result.rest!.then(() => { ended = true; });
    await vi.advanceTimersByTimeAsync(33_000);
    expect(ended).toBe(true);
  });

  it('finishes a slow read behind the page, and the next reader has all of it', async () => {
    const { result } = await waited(slow(5_000));
    expect(result.readStatus).toBe('partial');
    expect(result.recipientsSucceeded).toBe(4);
    expect(result.missingRecipients).toHaveLength(result.recipientsQueried - 4);
    await vi.advanceTimersByTimeAsync(40_000);
    const finished = await result.rest!;
    expect(finished.recipientsSucceeded).toBeGreaterThan(20);
    expect(finished.missingRecipients?.length ?? 0).toBe(finished.recipientsQueried - finished.recipientsSucceeded);
    const next = await waited(answers());
    expect(next.ms).toBe(0);
    expect(next.result.recipientsSucceeded).toBeGreaterThan(20);
  });

  it('shows what is kept at once, with its own time, while a new read goes on behind it', async () => {
    const first = at();
    expect((await waited(answers())).result.readStatus).toBe('complete');
    await vi.advanceTimersByTimeAsync(7 * HOUR);
    const old = await waited(slow(1_000));
    expect(old.ms).toBe(0);
    expect(old.result.readStatus).toBe('complete');
    expect(old.result.fetchedAt).toBe(first);
    expect(old.result.awards).toHaveLength(all.length);
    expect(old.result.awards.every((award) => award.readAt === first)).toBe(true);
    await vi.advanceTimersByTimeAsync(20_000);
    await old.result.rest;
    const fresh = await read(silent);
    expect(fresh.rest).toBeUndefined();
    expect(Date.parse(fresh.fetchedAt)).toBeGreaterThan(Date.parse(first) + 7 * HOUR - 1);
  });

  it('keeps the last good answer when the source goes silent, says so, and does not ask again for five minutes', async () => {
    const first = at();
    await waited(answers());
    await vi.advanceTimersByTimeAsync(7 * HOUR);
    const ask = vi.fn(silent);
    const { result } = await waited(ask);
    expect(result.sourceSilent).toBeUndefined();
    await vi.advanceTimersByTimeAsync(40_000);
    await result.rest;
    const asked = ask.mock.calls.length;
    const after = await read(ask);
    expect(after).toMatchObject({ sourceSilent: true, readStatus: 'complete', fetchedAt: first });
    expect(after.awards).toHaveLength(all.length);
    expect(ask.mock.calls.length).toBe(asked);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect((await read(ask)).rest).toBeDefined();
    await vi.advanceTimersByTimeAsync(0);
    expect(ask.mock.calls.length).toBeGreaterThan(asked);
  });

  it('a company that fails keeps its earlier answer and its earlier time, beside the new ones', async () => {
    const first = at();
    await waited(answers(5_000_000));
    await vi.advanceTimersByTimeAsync(7 * HOUR);
    const lost = all[0]!;
    const oneDown: FetchImpl = async (url, init) => (nameIn(init) === lost.recipient ? { ok: false, status: 400, json: async () => ({}) } : answers(9_000_000)(url, init));
    const { result } = await waited(oneDown);
    const now = await result.rest!;
    const row = (symbol: string) => now.awards.find((award) => award.tickers[0] === symbol)!;
    expect(row(lost.symbol)).toMatchObject({ amountUsd: 5_000_000, readAt: first });
    expect(row(all[1]!.symbol).amountUsd).toBe(9_000_000);
    expect(now.fetchedAt).toBe(first);
  });

  it('two readers at once share one read', async () => {
    const ask = vi.fn(answers());
    const [a, b] = await Promise.all([waited(ask), read(ask)]);
    expect(a.result.awards).toHaveLength(all.length);
    expect(b.recipientsQueried).toBe(all.length);
    expect(ask.mock.calls.length).toBe(all.length);
  });

  it('gives every company its turn, however many never answer', async () => {
    // The first eight on the list never answer. The rest take ten seconds each.
    const stuck = new Set(all.slice(0, 8).map((entry) => entry.recipient));
    const asked: string[] = [];
    const some: FetchImpl = (url, init) => {
      asked.push(nameIn(init));
      return stuck.has(nameIn(init)) ? silent(url, init) : slow(10_000)(url, init);
    };
    const first = await waited(some);
    await vi.advanceTimersByTimeAsync(40_000);
    await first.result.rest;
    expect(new Set(asked)).toEqual(stuck);
    for (let pass = 0; pass < 3; pass += 1) {
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      const { result } = await waited(some);
      await vi.advanceTimersByTimeAsync(40_000);
      await result.rest;
    }
    expect((await waited(some)).result.recipientsSucceeded).toBe(all.length - stuck.size);
    await vi.advanceTimersByTimeAsync(40_000);
  });

  it('goes on the next day from where the last pass stopped', async () => {
    const asked: string[] = [];
    const ten: FetchImpl = (url, init) => { asked.push(nameIn(init)); return slow(10_000)(url, init); };
    const pass = async () => {
      asked.length = 0;
      const { result } = await waited(ten);
      await vi.advanceTimersByTimeAsync(45_000);
      await result.rest;
      return [...asked];
    };
    const today = await pass();
    expect(today.length).toBeLessThan(all.length);
    await vi.advanceTimersByTimeAsync(24 * HOUR);
    const tomorrow = await pass();
    expect(tomorrow.slice(0, all.length - today.length).some((name) => today.includes(name))).toBe(false);
  });

  it('drops one company’s answer when it is itself over 30 days old, though the others were saved since', async () => {
    await waited(answers());
    const lost = all[0]!;
    const oneDown: FetchImpl = async (url, init) => (nameIn(init) === lost.recipient ? { ok: false, status: 400, json: async () => ({}) } : answers()(url, init));
    for (const days of [20, 11]) {
      await vi.advanceTimersByTimeAsync(days * 24 * HOUR);
      const { result } = await waited(oneDown);
      await result.rest;
    }
    const { result } = await waited(oneDown);
    expect(result.awards.some((award) => award.tickers[0] === lost.symbol)).toBe(false);
    expect(result).toMatchObject({ readStatus: 'partial', recipientsSucceeded: all.length - 1 });
  });

  it('one company that never answers is a part answer, not a silent source', async () => {
    const lost = all[0]!;
    const oneDown: FetchImpl = async (url, init) => (nameIn(init) === lost.recipient ? { ok: false, status: 400, json: async () => ({}) } : answers()(url, init));
    await waited(oneDown);
    const again = await waited(oneDown);
    await again.result.rest;
    const { result } = await waited(oneDown);
    expect(result.rest).toBeUndefined();
    expect(result.readStatus).toBe('partial');
    expect(result.sourceSilent).toBeUndefined();
  });
});

describe('answers made by older rules', () => {
  const KEPT = 'ingestion:gov-awards:companies:v1';
  type Entry = { readAt: string; rules?: number };
  /** Gives every kept answer these rules; undefined is an answer kept before they were numbered. */
  async function keptBy(rules: number | undefined) {
    const kept = (await cacheGet<Record<string, Entry>>(KEPT))!;
    await cacheSet(KEPT, Object.fromEntries(Object.entries(kept).map(([symbol, entry]) => [symbol, { ...entry, rules }])), 86_400);
  }

  it('are read again on the next visit, with the old answer on screen until then', async () => {
    await waited(answers(5_000_000));
    await keptBy(undefined);
    resetGovAwardsForTests();
    vi.setSystemTime(Date.now() + 60_000);
    const first = await read(answers(7_000_000));
    expect(first.awards.every((award) => award.amountUsd === 5_000_000)).toBe(true);
    expect(first.awards).toHaveLength(all.length);
    await first.rest;
    const next = await read(silent);
    expect(next.awards.every((award) => award.amountUsd === 7_000_000)).toBe(true);
    expect(next.rest).toBeUndefined();
  });

  it('replaces obsolete figures even if the previous rules just recorded an outage', async () => {
    await waited(answers(500));
    await keptBy(READ_RULES - 1);
    await cacheSet('ingestion:gov-awards:silent:v1', true, 300);
    const updated = await read(answers(700));
    expect(updated.rest).toBeDefined();
    await updated.rest;
    expect((await read(silent)).awards.map((a) => a.amountUsd)).toEqual(all.map(() => 700));
  });

  it('are the only ones asked for early: the same rules, or newer ones from another copy, wait their six hours', async () => {
    await waited(answers());
    for (const rules of [READ_RULES, READ_RULES + 1]) {
      await keptBy(rules);
      resetGovAwardsForTests();
      const asked = vi.fn(answers());
      expect((await read(asked)).rest).toBeUndefined();
      expect(asked).not.toHaveBeenCalled();
    }
  });
});

describe("a real answer: Intuitive Machines' search, read 1 January 2027", () => {
  it('lists the 3 largest of its own contracts and counts the one with nothing committed', async () => {
    const mine = lunr.results.filter((row) => row['Recipient Name'].startsWith('INTUITIVE MACHINES'));
    const paid = mine.filter((row) => row['Award Amount'] > 0);
    const fetchImpl: FetchImpl = async (_url, init) => ({
      ok: true, status: 200, json: async () => (nameIn(init) === 'Intuitive Machines' ? lunr : { page_metadata: { hasNext: false }, results: [] }),
    });
    const whole = (await waited(fetchImpl)).result;
    expect(whole.emptyCounts).toEqual({ LUNR: 1 });
    expect(whole.balanceUpdates?.filter((row) => row.usd === 0).map((row) => row.url)).toEqual(['https://www.usaspending.gov/award/CONT_AWD_80JSC027F0010_8000_80JSC027D0004_8000']);
    expect(whole.balanceUpdates?.filter((row) => row.usd > 0)).toHaveLength(paid.length - 3);
    expect(whole.foundCounts).toEqual({ LUNR: paid.length });
    expect(whole.truncatedRecipients).toBeUndefined();
    expect(whole.awards.map((award) => award.amountUsd).sort((a, b) => b! - a!)).toEqual(paid.map((row) => row['Award Amount']).sort((a, b) => b - a).slice(0, 3));
  });
});
