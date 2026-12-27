/**
 * A read kept for everyone opens the next page at once, says "not known" as it did, waits when it is too old, and is
 * never replaced by a worse one. The stand-in below keeps, ages and re-reads a copy as the host's own cache does.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const host = vi.hoisted(() => ({ on: true, copies: new Map<string, { body: string; at: number }>(), behind: [] as Promise<unknown>[], afterReply: [] as (() => Promise<unknown>)[] }));
vi.mock('next/cache', () => ({
  unstable_cache: (work: () => Promise<unknown>, parts: string[], { revalidate }: { revalidate: number }) => async () => {
    if (!host.on) throw new Error('Invariant: incrementalCache missing in unstable_cache');
    const key = parts.join();
    const save = (value: unknown) => {
      host.copies.set(key, { body: JSON.stringify(value), at: Date.now() });
      return value;
    };
    const found = host.copies.get(key);
    if (!found) return save(await work());
    if (Date.now() - found.at > revalidate * 1000) host.behind.push(work().then(save).catch(() => undefined));
    return JSON.parse(found.body) as unknown;
  },
}));
vi.mock('next/server', () => ({ after: (work: () => Promise<unknown>) => void host.afterReply.push(work) }));

import { keptForEveryone } from '@/lib/kept-reads';

const RULES = { fresh: 60, most: 600 };
const START = Date.parse('2026-12-28T01:00:00Z');
const later = (seconds: number) => vi.setSystemTime(START + seconds * 1000);
const behindThePage = () => Promise.all(host.behind.splice(0));

beforeEach(() => {
  host.on = true;
  host.copies.clear();
  host.behind.length = 0;
  host.afterReply.length = 0;
  vi.useFakeTimers({ toFake: ['Date'] });
  later(0);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('a read kept for everyone', () => {
  it('is read once, and the next page is given the same thing, "not known" included', async () => {
    const value = { rows: [{ symbol: 'NVDA', price: 181.5, change: Number.NaN, score: null, high: Number.POSITIVE_INFINITY }], note: 'as read' };
    const read = vi.fn(async () => value);
    expect(await keptForEveryone('a', read, RULES)).toEqual(value);
    later(59);
    const again = await keptForEveryone('a', read, RULES);
    expect(again).toEqual(value);
    // Unknown is never a nought, and a nought is never unknown.
    expect(again.rows[0]!.change).toBeNaN();
    expect(again.rows[0]!.score).toBeNull();
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('past its time is still given at once, and read again behind the page', async () => {
    let price = 100;
    const read = vi.fn(async () => price);
    await keptForEveryone('b', read, RULES);
    price = 101;
    later(61);
    expect(await keptForEveryone('b', read, RULES)).toBe(100);
    await behindThePage();
    expect(await keptForEveryone('b', read, RULES)).toBe(101);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('too old to give, the page waits for the new read, and it is asked for once', async () => {
    let price = 100;
    const read = vi.fn(async () => price);
    await keptForEveryone('c', read, RULES);
    price = 102;
    later(601);
    expect(await keptForEveryone('c', read, RULES)).toBe(102);
    expect(read).toHaveBeenCalledTimes(2);
  });

  it('a read that fails leaves the last good copy in place, and with none it is a failed read', async () => {
    const read = vi.fn(async () => 'good');
    await keptForEveryone('d', read, RULES);
    read.mockRejectedValue(new Error('the source is down'));
    later(61);
    expect(await keptForEveryone('d', read, RULES)).toBe('good');
    await behindThePage();
    expect(await keptForEveryone('d', read, RULES)).toBe('good');
    await behindThePage();
    const instead = vi.fn(async () => 'made up');
    await expect(keptForEveryone('never read', read, { ...RULES, instead })).rejects.toThrow('the source is down');
    expect(instead).not.toHaveBeenCalled();
  });

  it('a read with too little in it is given to that page and never kept', async () => {
    let rows = [1];
    const read = vi.fn(async () => rows);
    const rules = { ...RULES, worthKeeping: (value: number[]) => value.length > 1 };
    expect(await keptForEveryone('e', read, rules)).toEqual([1]);
    rows = [1, 2];
    expect(await keptForEveryone('e', read, rules)).toEqual([1, 2]);
    rows = [];
    later(61);
    expect(await keptForEveryone('e', read, rules)).toEqual([1, 2]);
    await behindThePage();
    expect(await keptForEveryone('e', read, rules)).toEqual([1, 2]);
  });

  it('pages that ask together share one read', async () => {
    const read = vi.fn(async () => 7);
    expect(await Promise.all([keptForEveryone('f', read, RULES), keptForEveryone('f', read, RULES), keptForEveryone('f', read, RULES)])).toEqual([7, 7, 7]);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('is finished after the reply when the page goes first', async () => {
    let answer: (value: string) => void = () => undefined;
    const page = keptForEveryone('g', () => new Promise<string>((resolve) => (answer = resolve)), RULES);
    await vi.waitFor(() => expect(host.afterReply).toHaveLength(1));
    let finished = false;
    const held = host.afterReply[0]!().then(() => (finished = true));
    await Promise.resolve();
    expect(finished).toBe(false);
    answer('read');
    expect(await page).toBe('read');
    await held;
    expect(finished).toBe(true);
  });

  it('with no cache to ask it is read as before, and nothing is kept', async () => {
    host.on = false;
    const read = vi.fn(async () => 'for everyone');
    const instead = vi.fn(async () => 'for this reader');
    expect(await keptForEveryone('h', read, { ...RULES, instead })).toBe('for this reader');
    expect(await keptForEveryone('h', read, RULES)).toBe('for everyone');
    expect(host.copies.size).toBe(0);
  });
});
