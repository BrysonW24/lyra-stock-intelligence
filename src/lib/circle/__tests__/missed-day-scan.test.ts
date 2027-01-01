// A missed trading day leaves an older scan as the newest one before today's: its score and price are not yesterday's.
import { describe, expect, it } from 'vitest';
import { fakeSupabase } from '@/lib/notifications/__tests__/fake-supabase';
import type { SupabaseLike } from '@/lib/subscribe-store';
import { ownSections } from '../full-read';
import { scanInputs } from '../read-sources';

const bar = (candle_time: string, close: number, signal_score: number, signal_status = 'watchlist_setup') => ({ id: candle_time, symbol: 'KSTL', candle_time, timeframe: '1h', signal_status, signal_score, raw_payload: { close } });
const read = (now: string, ...bars: ReturnType<typeof bar>[]) => scanInputs(fakeSupabase({ stock_signals: bars }) as unknown as SupabaseLike, Date.parse(now));
const page = async (now: string, ...bars: ReturnType<typeof bar>[]) => {
  const sections = ownSections({ ...(await read(now, ...bars)), companies: [], earnings: [], holdings: ['KSTL'], watched: [], world: null }, '2026-12-23', Date.parse(now));
  return { row: sections.find((s) => s.id === 'your-names')!.rows[0]!, setups: sections.find((s) => s.id === 'setups') };
};

const TUESDAY = '2026-12-22T20:30:00Z';
const AFTER = '2026-12-22T21:10:00Z';

describe('the scan before', () => {
  it('compares with the close of the trading day before', async () => {
    const { row, setups } = await page(AFTER, bar('2026-12-21T20:30:00Z', 50, 62), bar(TUESDAY, 52, 71));
    expect(row).toMatchObject({ value: '+4.0%', note: expect.stringContaining('Score 62 to 71') });
    expect(setups?.rows).toHaveLength(1);
  });

  it('makes no comparison across a trading day with no scan', async () => {
    const { row, setups } = await page(AFTER, bar('2026-12-18T20:30:00Z', 40, 62), bar(TUESDAY, 52, 71));
    expect(row).toMatchObject({ value: 'Not compared', note: expect.stringContaining('Score 71') });
    expect(setups).toBeUndefined();
  });

  it('does not take an earlier hour of the day before for its close', async () => {
    expect((await read(AFTER, bar('2026-12-21T17:30:00Z', 50, 62), bar(TUESDAY, 52, 71))).prior).toEqual([]);
  });

  it('compares over a weekend, over a holiday after a short day, and while the market is open', async () => {
    expect((await read('2026-12-21T21:10:00Z', bar('2026-12-18T20:30:00Z', 50, 62), bar('2026-12-21T20:30:00Z', 52, 71))).prior).toHaveLength(1);
    // Christmas Eve closed at 1pm in New York; the next session was Monday 28 December.
    expect((await read('2026-12-28T21:10:00Z', bar('2026-12-24T17:30:00Z', 50, 62), bar('2026-12-28T20:30:00Z', 52, 71))).prior).toHaveLength(1);
    expect((await read('2026-12-22T16:00:00Z', bar('2026-12-21T20:30:00Z', 50, 62), bar('2026-12-22T15:30:00Z', 52, 71))).prior).toHaveLength(1);
  });

  it('gives no earlier score or setup from other scoring rules, and still gives the price move', async () => {
    const before = { ...bar('2026-12-21T20:30:00Z', 50, 62, 'no_signal'), signal_type: 'rules_one' };
    const now = { ...bar(TUESDAY, 52, 71, 'strong_setup'), signal_type: 'rules_two' };
    const { row, setups } = await page(AFTER, before, now);
    expect(row).toMatchObject({ value: '+4.0%', note: expect.stringContaining('Score 71') });
    expect(row).toMatchObject({ note: expect.not.stringContaining('62') });
    expect(setups).toBeUndefined();
    // The same rules, or rules that were not kept, still compare.
    for (const signal_type of ['rules_two', null]) {
      const same = await page(AFTER, { ...before, signal_type } as typeof before, now);
      expect(same.row).toMatchObject({ note: expect.stringContaining('Score 62 to 71') });
      expect(same.setups?.rows).toHaveLength(1);
    }
  });

  it('asks the database for the rules of each scan', async () => {
    const asked: string[] = [];
    const db = fakeSupabase({ stock_signals: [bar(TUESDAY, 52, 71)] }) as unknown as SupabaseLike;
    const watched = { from: (table: string) => { const query = db.from(table); const select = query.select.bind(query); query.select = ((columns: string) => { asked.push(columns); return select(columns); }) as typeof query.select; return query; } } as unknown as SupabaseLike;
    await scanInputs(watched, Date.parse(AFTER));
    expect(asked.some((columns) => columns.split(',').includes('signal_score'))).toBe(true);
    for (const columns of asked.filter((each) => each.includes('signal_score'))) expect(columns.split(',')).toContain('signal_type');
  });

  it('still gives the latest scan when it is the first', async () => {
    expect(await read(AFTER, bar(TUESDAY, 52, 71))).toMatchObject({ scans: [{ symbol: 'KSTL' }], prior: [] });
  });
});
