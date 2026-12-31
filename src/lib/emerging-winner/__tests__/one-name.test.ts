/** An opened name is read alone: one row of the newest finished run, never the run's 300. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEMO_QUEUE } from '@/lib/emerging-winner/demo';

const createSupabaseServerClient = vi.fn();
vi.mock('@/lib/supabase/server', () => ({ createSupabaseServerClient: () => createSupabaseServerClient() }));

import { loadEmergingWinnerName } from '@/lib/emerging-winner/load';

type Row = { run_id: string; symbol: string; payload: { symbol: string; from: string } };
const row = (run_id: string, symbol: string): Row => ({ run_id, symbol, payload: { symbol, from: run_id } });
let runs: { id: string; started_at: string; engine_version: string; candidate_count: number | null }[];
let rows: Row[];
let failNames: boolean;
let sent: Row['payload'][];

/** Answers as the database does: only the rows every `eq` asks for, and no more of them than `limit`. */
function client() {
  return {
    from: (table: string) => {
      const asked: [keyof Row, string][] = [];
      let head = false;
      let most = Infinity;
      const chain: Record<string, unknown> = {
        select: (_columns: string, options?: { head?: boolean }) => ((head = Boolean(options?.head)), chain),
        order: () => chain,
        limit: (count: number) => ((most = count), chain),
        eq: (column: keyof Row, value: string) => (asked.push([column, value]), chain),
        then: (resolve: (value: unknown) => unknown) => {
          if (table === 'emerging_winner_runs') return Promise.resolve({ data: runs, error: null }).then(resolve);
          const found = rows.filter((r) => asked.every(([column, value]) => r[column] === value));
          if (head) return Promise.resolve({ count: found.length, data: null, error: null }).then(resolve);
          if (failNames) return Promise.resolve({ data: null, error: { message: 'timeout' } }).then(resolve);
          const data = found.slice(0, most).map(({ payload }) => ({ payload }));
          sent.push(...data.map(({ payload }) => payload));
          return Promise.resolve({ data, error: null }).then(resolve);
        },
      };
      return chain;
    },
  };
}

beforeEach(() => {
  runs = [
    { id: 'half', started_at: '2026-12-23T20:00:00Z', engine_version: 'ew-v1', candidate_count: null },
    { id: 'whole', started_at: '2026-12-22T20:00:00Z', engine_version: 'ew-v1', candidate_count: 3 },
  ];
  rows = [row('half', 'XQTM'), row('whole', 'XNWR'), row('whole', 'XQTM'), row('whole', 'XHLD')];
  failNames = false;
  sent = [];
  createSupabaseServerClient.mockReset().mockResolvedValue(client());
});

describe('loadEmergingWinnerName', () => {
  it('reads the one company from the newest finished run, and says a newer one was passed over', async () => {
    const run = await loadEmergingWinnerName('XQTM');
    expect(run.queue).toEqual([{ symbol: 'XQTM', from: 'whole' }]);
    expect(run).toMatchObject({ generated_at: '2026-12-22T20:00:00Z', demo: false, passedOver: { runAt: '2026-12-23T20:00:00Z' } });
    expect(sent).toHaveLength(1);
  });

  it('has nobody when the run does not hold the name, with the run\'s own date', async () => {
    expect(await loadEmergingWinnerName('GONE')).toMatchObject({ queue: [], generated_at: '2026-12-22T20:00:00Z', demo: false });
  });

  it('says why when there is no finished run', async () => {
    runs = [runs[0]!];
    expect(await loadEmergingWinnerName('XQTM')).toMatchObject({ queue: [], empty: { reason: 'unfinished' } });
  });

  it('is unavailable when the read fails, never a name that is not there', async () => {
    failNames = true;
    expect(await loadEmergingWinnerName('XQTM')).toMatchObject({ unavailable: true, queue: [] });
    createSupabaseServerClient.mockResolvedValue({ from: () => { throw new Error('network'); } });
    expect(await loadEmergingWinnerName('XQTM')).toMatchObject({ unavailable: true, queue: [] });
  });

  it('is the labelled sample without Supabase', async () => {
    createSupabaseServerClient.mockResolvedValue(null);
    const { symbol } = DEMO_QUEUE.queue[1]!;
    const run = await loadEmergingWinnerName(symbol);
    expect(run.demo).toBe(true);
    expect(run.queue.map((company) => company.symbol)).toEqual([symbol]);
  });
});
