/** The stored read behind who is counted: an old row, two that disagree and none at all are told apart. */
import { beforeEach, expect, it, vi } from 'vitest';
import { SCANNED_NAMES } from '@/lib/sec/names';

type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ week: [] as Row[], older: [] as Row[], olderError: null as unknown, asked: [] as string[][], kept: new Map<string, unknown>() }));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => db.kept.get(key) ?? null,
  cacheSet: async (key: string, value: unknown) => { db.kept.set(key, value); },
}));
vi.mock('@/lib/supabase/server', () => ({
  createSupabaseServerClient: async () => ({
    from: () => ({
      select: () => ({
        gte: () => ({ order: () => ({ limit: async () => ({ data: db.week, error: null }) }) }),
        in: (_column: string, symbols: string[]) => {
          db.asked.push(symbols);
          return { lte: () => ({ order: () => ({ limit: async () => ({ data: db.olderError ? null : db.older.filter((row) => symbols.includes(String(row.symbol))), error: db.olderError }) }) }) };
        },
      }),
    }),
  }),
}));

import { isCompared, readPriceSpread } from '@/lib/price-context-live';

const [own, old, two, never, ...rest] = SCANNED_NAMES.map(([symbol]) => symbol);
const now = new Date('2026-12-30T05:00:00Z');
const stored = (symbol: string, pe: number, day = '2026-12-29') => ({ symbol, pe, price_to_sales: 3, snapshot_date: day, source_name: 'Finnhub company profile and metrics' });

beforeEach(() => {
  db.kept.clear();
  db.asked = [];
  db.olderError = null;
  db.week = [stored(own!, 30), stored(two!, 10), stored(two!, 11), ...rest.map((symbol, index) => stored(symbol, 5 + index))];
  db.older = [stored(two!, 10), stored(old!, 9, '2026-12-01')];
});

it('says why each missing company is left out', async () => {
  const answer = await readPriceSpread(own!, now);
  expect(answer).toMatchObject({ state: 'ready', spread: { measure: 'profit', value: 30, leftOut: { loss: 0, none: 1, old: 1, differ: 1 } } });
  expect(db.asked).toEqual([expect.arrayContaining([old, two, never])]);
  // The second company asked about that day reads what is kept.
  await readPriceSpread(rest[0]!, now);
  expect(db.asked).toHaveLength(1);
});

it('never guesses the counts when the older rows could not be read', async () => {
  db.olderError = { message: 'no answer' };
  expect(await readPriceSpread(own!, now)).toEqual({ state: 'failed' });
});

it('has nothing to compare for a company with no row this week', async () => {
  expect(await readPriceSpread(never!, now)).toEqual({ state: 'no-figure' });
  expect(isCompared(own!.toLowerCase())).toBe(true);
  expect(isCompared('BHP.AX')).toBe(false);
});
