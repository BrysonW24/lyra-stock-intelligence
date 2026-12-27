/** A US company someone has added by hand: Portfolio's Company health card says its accounts are not saved yet, and the day they are due. */
import { readFileSync } from 'node:fs';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { list, kept } = vi.hoisted(() => ({ list: { down: false, asked: [] as string[][], active: ['OWN', 'BRK.B'] }, kept: vi.fn() }));
vi.mock('@/lib/supabase/server', () => ({
  createSupabasePublicClient: () => ({
    from: (table: string) => {
      let wanted: string[] = [];
      const query = {
        select: () => query,
        eq: (column: string, value: unknown) => { expect([table, column, value]).toEqual(['stock_tickers', 'is_active', true]); return query; },
        in: (_column: string, symbols: string[]) => { wanted = symbols; return query; },
        limit: () => query,
        abortSignal: async () => {
          list.asked.push(wanted);
          return list.down ? { data: null, error: { code: '57014' } } : { data: list.active.filter((symbol) => wanted.includes(symbol)).map((symbol) => ({ symbol })), error: null };
        },
      };
      return query;
    },
  }),
}));
vi.mock('@/lib/sec/read', () => ({ keptCompanies: kept, refreshCompanies: vi.fn() }));
// Work left for after the answer needs a real request around it.
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), after: vi.fn() }));

import { POST } from '@/app/api/holdings/health/route';
import { nextSaveDay, SAVES_AT } from '../saved-accounts';

const health = async (symbols: string[]) =>
  ((await (await POST(new NextRequest('http://lyra.test/api/holdings/health', { method: 'POST', body: JSON.stringify({ symbols }) }))).json()) as { health: Record<string, { words: string }> }).health;

beforeEach(() => {
  Object.assign(list, { down: false, asked: [] });
  kept.mockReset().mockImplementation(async (symbols: string[]) => Object.fromEntries(symbols.map((symbol) => [symbol, symbol.endsWith('.AX') ? null : undefined])));
  vi.stubEnv('ENABLE_SAVED_ACCOUNTS', 'true');
  // Monday 28 December 2026, 1pm in Sydney.
  vi.useFakeTimers({ now: Date.parse('2026-12-28T02:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe('a company with no accounts saved', () => {
  it('says so and the day they are due, when the job will save them', async () => {
    expect(await health(['OWN', 'BRK.B', 'CBA.AX'])).toEqual({
      OWN: { words: 'Accounts not saved yet, due Tue 29 Dec' },
      'BRK.B': { words: 'Accounts not saved yet, due Tue 29 Dec' },
      'CBA.AX': { words: 'No checks for ASX shares yet' },
    });
    expect(list.asked).toEqual([['OWN', 'BRK.B']]);
  });

  it('is promised no day when it is only on the reader’s device, or when the list was not read', async () => {
    expect((await health(['ELSE'])).ELSE).toEqual({ words: 'Lyra has not saved its accounts' });
    list.down = true;
    expect((await health(['OWN'])).OWN).toEqual({ words: 'Lyra has not saved its accounts' });
  });

  it('is never looked for while the switch is off', async () => {
    vi.stubEnv('ENABLE_SAVED_ACCOUNTS', '');
    expect((await health(['OWN'])).OWN).toEqual({ words: 'Accounts not read yet' });
    expect(list.asked).toEqual([]);
  });
});

describe('the day they are due', () => {
  it('is the next morning after a US trading day, by the job’s own timetable', () => {
    const cron = /cron: '(\d+) (\d+) \* \* 1-5'/.exec(readFileSync('.github/workflows/nightly-maintenance.yml', 'utf8'))!;
    expect(SAVES_AT).toEqual({ hour: Number(cron[2]), minute: Number(cron[1]) });
    for (const [now, day] of [
      ['2026-12-27T00:00:00Z', 'Tue 29 Dec'], // Sunday in Sydney
      ['2026-12-28T22:04:00Z', 'Tue 29 Dec'],
      // The run has started, so it may have passed a company added now.
      ['2026-12-28T22:05:00Z', 'Wed 30 Dec'],
      ['2027-01-01T22:04:00Z', 'Sat 2 Jan'],
      ['2027-01-01T22:06:00Z', 'Tue 5 Jan'],
      ['2027-07-01T12:00:00Z', 'Fri 2 Jul'], // winter in Sydney
    ] as const) expect([now, nextSaveDay(new Date(now))]).toEqual([now, day]);
  });
});
