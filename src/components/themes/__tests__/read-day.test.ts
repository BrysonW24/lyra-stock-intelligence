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

  it('shares concurrent page reads, but never reuses averages from different companies', async () => {
    const read = answering((symbol) => closes(symbol === 'D' ? -8 : 1));
    const grid = ['A', 'B', 'C'];
    const [first, second] = await Promise.all([readThemesDay({ grid }, read), readThemesDay({ grid: [...grid] }, read)]);
    expect(second).toEqual(first);
    expect(asked(read)).toEqual(grid);
    const updated = await readThemesDay({ grid: ['A', 'B', 'D'] }, read);
    expect(updated?.themes.grid?.move).toBeCloseTo(-2);
    expect(store.keep).toEqual([1800, 1800]);
  });

  it('counts only comparable closes toward a full refresh interval', async () => {
    const read = answering((symbol) => symbol === 'D' ? { dates: dates.slice(-1), closes: [50], lastDayFinished: true } : closes(1));
    const day = await readThemesDay({ grid: ['A', 'B', 'C', 'D'] }, read);
    expect(day?.themes.grid?.counted).toBe(3);
    expect(store.keep).toEqual([300]);
  });

  it('omits a missing prior session from the daily average and retries the partial result sooner', async () => {
    const gap = closes(90);
    gap.dates = gap.dates.filter((date) => date !== '2026-12-23');
    gap.closes.splice(-2, 1);
    const read = answering((symbol) => symbol === 'D' ? gap : closes(1));
    const day = await readThemesDay({ grid: ['A', 'B', 'C', 'D'] }, read);
    expect(day?.themes.grid?.counted).toBe(3);
    expect(day?.themes.grid?.move).toBeCloseTo(1);
    expect(store.keep).toEqual([300]);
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

  it('does not launch later batches or write a new snapshot after the page timed out', async () => {
    let finish!: (value: ReturnType<typeof closes>) => void;
    const initial = new Promise<ReturnType<typeof closes>>((resolve) => { finish = resolve; });
    const read = vi.fn<typeof readDailyCloses>(() => initial);
    expect(await readThemesDay({ grid: many }, read, 10)).toBeNull();
    finish(closes(1));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(read).toHaveBeenCalledTimes(30);
    expect(store.keep).toEqual([]);
  });

  it('is null and never an error when a read breaks', async () => {
    const read = vi.fn<typeof readDailyCloses>(async () => {
      throw new Error('no network');
    });
    expect(await readThemesDay({ grid: ['A', 'B', 'C'] }, read)).toBeNull();
  });
});
