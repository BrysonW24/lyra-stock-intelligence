/** The read behind Themes: every US company's closes once, kept for the next reader, and never an error for the page. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { readDailyCloses } from '@/lib/market/daily-closes';

const { store } = vi.hoisted(() => ({ store: { kept: new Map<string, unknown>(), keep: [] as number[], retired: new Set<string>() } }));
vi.mock('@/lib/cache', () => ({
  cacheGet: async (key: string) => store.kept.get(key) ?? null,
  cacheSet: async (key: string, value: unknown, seconds: number) => {
    store.kept.set(key, value);
    store.keep.push(seconds);
    return true;
  },
}));
vi.mock('@/lib/retired-symbols', () => ({ retiredAmong: async () => store.retired }));

import { readThemesDay } from '@/components/themes/read-day';

const dates = Array.from({ length: 60 }, (_, at) => new Date(Date.UTC(2026, 9, 26 + at)).toISOString().slice(0, 10));
const closes = (move: number) => ({ dates, closes: dates.map((_, at) => (at === dates.length - 1 ? 100 + move : 100)), lastDayFinished: true });
const answering = (answer: (symbol: string) => ReturnType<typeof closes> | null) => vi.fn<typeof readDailyCloses>(async (symbol) => answer(symbol));
const asked = (read: ReturnType<typeof answering>) => read.mock.calls.map(([symbol]) => symbol);
const many = Array.from({ length: 70 }, (_, at) => `N${at}`);

beforeEach(() => {
  store.kept.clear();
  store.keep.length = 0;
  store.retired = new Set();
});
afterEach(() => vi.restoreAllMocks());

describe('the read behind Themes', () => {
  it('asks for each US company once, whatever themes it is in, and keeps the figures for the next reader', async () => {
    const read = answering(() => closes(2));
    const companies = { grid: ['A', 'B', 'C'], atoms: ['B', 'C', 'D', 'AI.PA'] };
    const day = await readThemesDay(companies, read);
    expect(asked(read).sort()).toEqual(['A', 'B', 'C', 'D']);
    expect(day).toMatchObject({ day: dates.at(-1), themes: { grid: { counted: 3 }, atoms: { counted: 3 } } });
    expect(day!.themes.grid!.move).toBeCloseTo(2);
    expect(await readThemesDay(companies, read)).toEqual(day);
    expect(read).toHaveBeenCalledTimes(4);
    expect(store.keep).toEqual([30 * 60]);
  });

  it('never asks for a retired ticker, which can be another company\'s now', async () => {
    store.retired = new Set(['D']);
    const read = answering(() => closes(1));
    await readThemesDay({ grid: ['A', 'B', 'C', 'D'] }, read);
    expect(asked(read)).not.toContain('D');
  });

  it('asks again sooner when many prices were missing', async () => {
    await readThemesDay({ grid: ['A', 'B', 'C'], rest: ['X', 'Y', 'Z'] }, answering((symbol) => ('ABC'.includes(symbol) ? closes(1) : null)));
    expect(store.keep).toEqual([5 * 60]);
  });

  it('stops after the first group when the source is away, and keeps nothing', async () => {
    const read = answering(() => null);
    expect(await readThemesDay({ grid: many }, read)).toBeNull();
    expect(read).toHaveBeenCalledTimes(30);
    expect(store.keep).toEqual([]);
  });

  it('gives up after its limit, so a slow source never holds the page open', async () => {
    const slow = vi.fn<typeof readDailyCloses>(() => new Promise(() => undefined));
    expect(await readThemesDay({ grid: ['A', 'B', 'C'] }, slow, 10)).toBeNull();
  });

  it('is null and never an error when a read breaks', async () => {
    const read = vi.fn<typeof readDailyCloses>(async () => {
      throw new Error('no network');
    });
    expect(await readThemesDay({ grid: ['A', 'B', 'C'] }, read)).toBeNull();
  });
});
