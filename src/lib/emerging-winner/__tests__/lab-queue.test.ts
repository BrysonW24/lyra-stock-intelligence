/**
 * The Model Lab's page is given the latest finished run's day and the few facts it counts companies by. The companies
 * themselves come to over 2 MB, and wait for a run. What it says of the run is what the whole read says.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';
import type { EmergingWinnerResult } from '@/lib/emerging-winner/types';

const createSupabaseServerClient = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: () => createSupabaseServerClient() }));

import { loadEmergingWinnerQueue, loadLabQueue, PAGE } from '@/lib/emerging-winner/load';

let runs: { id: string; started_at: string; engine_version: string; candidate_count: number }[];
let companies: (Pick<EmergingWinnerResult, 'symbol' | 'archetype' | 'market_cap'> & { risk?: { blocked: boolean }; padding: string })[];
let failPage: number | null;
let sent: number;

/** One asked-for column of a stored company, "name:payload->part->part" as the database reads it. */
const column = (payload: unknown, asked: string) => {
  const [name, path] = asked.split(':');
  const value = path.split(/->>?/).slice(1).reduce((at: unknown, key) => (at as Record<string, unknown> | undefined)?.[key], payload);
  return [name, value ?? null];
};

/** Answers as the database does: only the columns asked for. */
function client() {
  return {
    from: (table: string) => {
      let columns = '';
      let head = false;
      let range: [number, number] = [0, 0];
      const chain: Record<string, unknown> = {};
      for (const step of ['order', 'limit', 'eq']) chain[step] = () => chain;
      chain.select = (asked: string, options?: { head?: boolean }) => {
        columns = asked;
        head = Boolean(options?.head);
        return chain;
      };
      chain.range = (from: number, to: number) => {
        range = [from, to];
        return chain;
      };
      chain.then = (resolve: (value: unknown) => unknown) => {
        if (table === 'emerging_winner_runs') return Promise.resolve({ data: runs, error: null }).then(resolve);
        if (head) return Promise.resolve({ count: companies.length, data: null, error: null }).then(resolve);
        if (failPage === range[0] / PAGE) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(resolve);
        const data = companies.slice(range[0], range[1] + 1).map((payload) => (columns === 'payload' ? { payload } : Object.fromEntries(columns.split(',').map((asked) => column(payload, asked)))));
        sent += JSON.stringify(data).length;
        return Promise.resolve({ data, error: null }).then(resolve);
      };
      return chain;
    },
  };
}

beforeEach(() => {
  companies = Array.from({ length: PAGE + 50 }, (_, i) => ({
    symbol: `T${i}`,
    archetype: i < 3 ? 'Space / Defence Supplier' : 'Speculative narrative',
    market_cap: i === 1 ? null : i * 1e7,
    risk: i === 2 ? undefined : { blocked: i === 0 },
    padding: 'x'.repeat(8_000),
  }));
  runs = [{ id: 'r1', started_at: '2026-12-25T22:22:46Z', engine_version: 'ew-v1', candidate_count: companies.length }];
  failPage = null;
  sent = 0;
  createSupabaseServerClient.mockReset().mockResolvedValue(client());
});

describe("the run behind the Model Lab's page", () => {
  it('comes with its day and what each company is counted by, and nothing more of any company', async () => {
    const lab = await loadLabQueue();
    expect(lab.queue).toEqual([]);
    expect(lab.waiting!.companies).toHaveLength(PAGE + 50);
    expect(lab.waiting!.companies.slice(0, 4)).toEqual([
      { symbol: 'T0', archetype: 'Space / Defence Supplier', market_cap: 0, blocked: true },
      { symbol: 'T1', archetype: 'Space / Defence Supplier', market_cap: null, blocked: false },
      { symbol: 'T2', archetype: 'Space / Defence Supplier', market_cap: 2e7, blocked: null },
      { symbol: 'T3', archetype: 'Speculative narrative', market_cap: 3e7, blocked: false },
    ]);
    expect(sent).toBeLessThan(40_000);
    const { queue, ...whole } = await loadEmergingWinnerQueue();
    expect(queue).toHaveLength(PAGE + 50);
    expect(lab).toEqual({ ...whole, queue: [], waiting: lab.waiting });
  });

  it('is unavailable when a part of it could not be read, never a part of a run', async () => {
    failPage = 1;
    expect(await loadLabQueue()).toMatchObject({ unavailable: true, queue: [] });
    expect((await loadLabQueue()).waiting).toBeUndefined();
  });

  it('is the illustrative set where there is no finished run', async () => {
    runs = [];
    expect(await loadLabQueue()).toBe(DEMO_QUEUE);
  });
});
