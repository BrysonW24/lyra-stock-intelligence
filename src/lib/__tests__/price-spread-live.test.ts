/** The stored read behind who is counted: an old row and none at all are told apart, and rows kept too long are read again. */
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

const [own, old, late, never, ...rest] = SCANNED_NAMES.map(([symbol]) => symbol);
const now = new Date('2026-12-30T05:00:00Z');
const stored = (symbol: string, pe: number, day = '2026-12-29') => ({ symbol, pe, price_to_sales: 3, snapshot_date: day, source_name: 'Finnhub company profile and metrics' });

beforeEach(() => {
  db.kept.clear();
  db.asked = [];
  db.olderError = null;
  db.week = [stored(own!, 30), stored(late!, 10), ...rest.map((symbol, index) => stored(symbol, 5 + index))];
  db.older = [stored(late!, 10), stored(old!, 9, '2026-12-01')];
});

it('says why each missing company is left out', async () => {
  const answer = await readPriceSpread(own!, now);
  expect(answer).toMatchObject({ state: 'ready', spread: { measure: 'profit', value: 30, leftOut: { loss: 0, none: 1, old: 1 } } });
  expect(db.asked).toEqual([[old, never]]);
  // The second company asked about that day reads what is kept.
  await readPriceSpread(rest[0]!, now);
  expect(db.asked).toHaveLength(1);
});

it('reads the week again when a company was stored after the kept rows', async () => {
  const whole = db.week;
  db.week = whole.filter((row) => row.symbol !== late);
  db.older = [stored(old!, 9, '2026-12-01')];
  expect(await readPriceSpread(own!, now)).toMatchObject({ state: 'ready', spread: { leftOut: { loss: 0, none: 2, old: 1 } } });
  // The nightly job stores it. The reasons are no longer kept, and the rows still are.
  db.week = whole;
  db.older = [stored(late!, 10), stored(old!, 9, '2026-12-01')];
  for (const key of db.kept.keys()) if (key.includes('away')) db.kept.delete(key);
  const answer = await readPriceSpread(own!, now);
  expect(answer).toMatchObject({ state: 'ready', spread: { leftOut: { loss: 0, none: 1, old: 1 } } });
  expect(answer.state === 'ready' && answer.spread.others).toHaveLength(rest.length + 1);
});

it('does not load, and keeps no reasons, when reading again does not settle it', async () => {
  db.week = db.week.filter((row) => row.symbol !== late);
  expect(await readPriceSpread(own!, now)).toEqual({ state: 'failed' });
  expect([...db.kept.keys()].some((key) => key.includes('away'))).toBe(false);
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
