import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveRadarScoreDay, type RadarScoreDay, type RadarScoreDb } from '@/lib/market/radar-score-days';

const live = vi.hoisted(() => vi.fn());
vi.mock('@/lib/live-signals', () => ({ buildLiveSignal: live }));

/** 02:40 UTC on Thursday 31 Dec: 9:40pm on Wednesday in New York. */
const NOW = new Date('2026-12-31T02:40:00Z');
const DAY = '2026-12-30';
const read = (score: number | null, scoredDay: string | null = DAY, lastUpdated = NOW.toISOString()) => ({ score, scoredDay, lastUpdated });

/** The table by its own rules: a name with a score is left alone, one without can be filled. */
function store(symbols: string[]) {
  const table = new Map<string, RadarScoreDay>();
  const saves: string[] = [];
  const db: RadarScoreDb = {
    names: async () => ({ data: symbols.map((symbol) => ({ symbol })), error: null }),
    save: async (day, _app, rows) => {
      saves.push(day);
      let written = 0;
      for (const row of rows) {
        const held = table.get(row.symbol);
        if (held && (held.score !== null || row.score === null)) continue;
        table.set(row.symbol, row);
        written += 1;
      }
      return { data: written, error: null };
    },
    kept: async () => ({ data: [...table.values()].map(({ symbol, score }) => ({ symbol, score })), error: null }),
  };
  return { db, table, saves };
}

beforeEach(() => void live.mockReset());

describe("keeping a session's Radar scores", () => {
  it('keeps every listed name, scored or not, and reads the list back in Radar order', async () => {
    const answers: Record<string, unknown> = { ZED: read(70), ANT: read(70), TOP: read(91), LATE: read(55, '2026-12-29'), GONE: null, NIL: read(0) };
    live.mockImplementation(async (symbol: string) => answers[symbol] ?? null);
    const { db, table, saves } = store(Object.keys(answers));
    expect(await saveRadarScoreDay(db, NOW)).toEqual({ status: 'saved', day: DAY, listed: 6, scored: 4, unasked: 0, written: 6, changedSince: 0, top: ['TOP', 'ANT', 'ZED', 'NIL', 'GONE', 'LATE'] });
    expect(saves).toEqual([DAY]);
    // The score its figures give now: asked plainly, the list answers with the one already saved.
    expect(live).toHaveBeenCalledWith('TOP', undefined, undefined, { worked: true });
    expect(table.get('LATE')).toEqual({ symbol: 'LATE', score: null, missing: 'behind', scored_day: '2026-12-29' });
    expect(table.get('GONE')).toEqual({ symbol: 'GONE', score: null, missing: 'no-score', scored_day: null });
    expect(table.get('NIL')).toEqual({ symbol: 'NIL', score: 0, missing: null, scored_day: DAY });
  });

  it('on a second run fills a gap, keeps what it had, and counts the scores the source has changed', async () => {
    live.mockImplementation(async (symbol: string) => (symbol === 'BBB' ? null : read(60)));
    const { db, table } = store(['AAA', 'BBB']);
    await saveRadarScoreDay(db, NOW);
    live.mockImplementation(async (symbol: string) => (symbol === 'BBB' ? read(80) : read(61)));
    expect(await saveRadarScoreDay(db, NOW)).toMatchObject({ status: 'saved', written: 1, changedSince: 1, top: ['BBB', 'AAA'] });
    expect(table.get('AAA')!.score).toBe(60);
  });

  describe('when the source is slow', () => {
    beforeEach(() => void vi.useFakeTimers({ now: NOW }));
    afterEach(() => void vi.useRealTimers());
    const NAMES = Array.from({ length: 99 }, (_, at) => `N${String(at).padStart(2, '0')}`);
    /** Each name takes the source's whole 8 seconds, eight at a time: 104 seconds for them all. */
    const slow = () => live.mockImplementation((symbol: string) => new Promise((done) => setTimeout(() => done(read(50 + (Number(symbol.slice(1)) % 40))), 8_000)));

    it('saves what it has read before the host stops it, and leaves the rest as gaps', async () => {
      slow();
      const { db, table } = store(NAMES);
      const run = saveRadarScoreDay(db, NOW);
      await vi.advanceTimersByTimeAsync(48_000);
      expect(await run).toMatchObject({ status: 'saved', listed: 99, scored: 40, unasked: 59, written: 99 });
      expect(table.get('N98')).toEqual({ symbol: 'N98', score: null, missing: 'no-score', scored_day: null });
    });

    it('asks about those gaps first the next time, so a slow second run still fills them', async () => {
      slow();
      const { db, table } = store(NAMES);
      const first = saveRadarScoreDay(db, NOW);
      await vi.advanceTimersByTimeAsync(48_000);
      await first;
      live.mockClear();
      const second = saveRadarScoreDay(db, NOW);
      await vi.advanceTimersByTimeAsync(48_000);
      expect(await second).toMatchObject({ status: 'saved', written: 40 });
      expect(live.mock.calls.slice(0, 8).map(([symbol]) => symbol)).toEqual(NAMES.slice(40, 48));
      expect([...table.values()].filter(({ score }) => score !== null)).toHaveLength(80);
    });
  });

  it('keeps an ASX name on its own last session when its market was shut that day', async () => {
    // 26 January 2027 is a holiday in Sydney and a trading day in New York.
    live.mockImplementation(async (symbol: string) => read(symbol === 'BHP.AX' ? 64 : 50, symbol === 'BHP.AX' ? '2027-01-25' : '2027-01-26', '2027-01-27T02:40:00Z'));
    const { db, table } = store(['BHP.AX', 'NVDA']);
    expect(await saveRadarScoreDay(db, new Date('2027-01-27T02:40:00Z'))).toMatchObject({ day: '2027-01-26', scored: 2 });
    expect(table.get('BHP.AX')).toEqual({ symbol: 'BHP.AX', score: 64, missing: null, scored_day: '2027-01-25' });
  });

  it.each([
    ['before it left', '2026-12-25T02:40:00Z', '2026-12-24', ['NVDA', 'VRNS']],
    ['on the day it left', '2026-12-29T02:40:00Z', '2026-12-28', ['NVDA']],
    ['after it left', '2026-12-30T02:40:00Z', '2026-12-29', ['NVDA']],
  ])('lists a company %s only while it still traded', async (_when, now, day, listed) => {
    // Varonis left the market on 28 Dec 2026 (contracts/ended-listings.json) and is still in the scan's own list.
    live.mockImplementation(async () => read(50, day, now));
    const { db, table } = store(['NVDA', 'VRNS']);
    expect(await saveRadarScoreDay(db, new Date(now))).toMatchObject({ status: 'saved', day, listed: listed.length, scored: listed.length });
    expect([...table.keys()].sort()).toEqual(listed);
    expect(live.mock.calls.map(([symbol]) => symbol).sort()).toEqual(listed);
  });

  it('does not keep a score worked out from prices read before the close', async () => {
    // Read at 3:50pm in New York and held in a cache: by the clock its last bar now looks finished.
    live.mockImplementation(async (symbol: string) => read(70, DAY, symbol === 'OLD' ? '2026-12-30T20:50:00Z' : '2026-12-31T02:40:05Z'));
    const { db, table } = store(['OLD', 'NEW']);
    expect(await saveRadarScoreDay(db, NOW)).toMatchObject({ status: 'saved', scored: 1 });
    expect(table.get('OLD')).toMatchObject({ score: null, missing: 'no-score' });
  });

  it('saves nothing when no price could be read, so a list of gaps never stands for the session', async () => {
    live.mockRejectedValue(new Error('no answer'));
    const { db, saves } = store(['AAA', 'BBB']);
    expect(await saveRadarScoreDay(db, NOW)).toEqual({ status: 'failed', reason: 'no-prices' });
    expect(saves).toEqual([]);
  });

  it('asks for no price before the table exists, and says a refused save failed', async () => {
    const { db } = store(['AAA']);
    expect(await saveRadarScoreDay({ ...db, kept: async () => ({ data: null, error: { code: 'PGRST205' } }) }, NOW)).toEqual({ status: 'not-applied' });
    expect(live).not.toHaveBeenCalled();
    live.mockResolvedValue(read(50));
    expect(await saveRadarScoreDay({ ...db, save: async () => ({ data: null, error: { code: 'P0001' } }) }, NOW)).toEqual({ status: 'failed', reason: 'save P0001' });
  });
});
