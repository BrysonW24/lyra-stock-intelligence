import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { FactsDb } from '@/lib/ingestion/company-facts';
import type { IndustryRow } from '@/lib/ingestion/size-rank';
import type { DatedClose } from '@/lib/live-signals';
import { isTradingDayOn } from '@/lib/market-calendar';
import type { SignalRow, TickerSetting } from '@/types/scanner';
import { againstIndustry, closesByDay, industryGroup } from '../against-industry';
import { readAgainstIndustry, readIndustryMoves } from '../against-industry-read';
import { breadth } from '../moves';

const prices = vi.hoisted(() => ({ recentCloses: vi.fn() }));
vi.mock('@/lib/live-signals', () => prices);
const left = vi.hoisted(() => ({ names: [] as string[] }));
vi.mock('@/lib/retired-symbols', () => ({ retiredAmong: async (symbols: string[]) => new Set(symbols.filter((symbol) => left.names.includes(symbol))) }));

/** Thu 31 Dec 2026, 8am in New York: the last session that has finished is Wed 30 Dec. */
const NOW = new Date('2026-12-31T13:00:00Z');
const TO = '2026-12-30';
/** Every New York session of the year to 30 Dec, oldest first. */
const SESSIONS = Array.from({ length: 366 }, (_, back) => new Date(Date.parse(TO) - (365 - back) * 86_400_000).toISOString().slice(0, 10)).filter((day) => isTradingDayOn(day, 'US'));
const BEFORE = SESSIONS.at(-2)!;

/** Closes that stand at `base` until the last session, then move by `move` percent. */
const moved = (move: number, base = 100): DatedClose[] => SESSIONS.map((day) => ({ day, close: day === TO ? base * (1 + move / 100) : base }));
const without = (closes: DatedClose[], ...days: string[]) => closes.map((one) => (days.includes(one.day) ? { ...one, close: null } : one));

/** The drawing's own figures: AMD against twelve others. */
const DRAWN: Record<string, number> = { NVDA: 1.2, AVGO: 0.9, MU: 3.1, INTC: -0.8, GFS: 0.5, MRVL: 2.6, TXN: 0.3, ADI: 0.7, ON: -1.1, NXPI: 0, MCHP: -0.4, SWKS: 1 };
const all = (moves: Record<string, number>) => new Map(Object.entries(moves).map(([symbol, move]) => [symbol, moved(move)]));
const days = (closes: Map<string, DatedClose[]>) => new Map([...closes].map(([symbol, own]) => [symbol, closesByDay(own)]));
const alone = (moves: Record<string, number>) => Object.keys(moves).map((symbol) => [symbol]);

describe('the comparison', () => {
  it('sets the stock against the middle of the others, from the figures as printed', () => {
    const [close] = againstIndustry(moved(2.4), alone(DRAWN), days(all(DRAWN)))!;
    expect(close).toMatchObject({ span: 'close', from: BEFORE, to: TO, mine: 24, middle: 6, ahead: 18, leftOut: [], chart: null });
    expect(close!.others.map(({ symbol }) => symbol)).toEqual(['MU', 'MRVL', 'NVDA', 'SWKS', 'AVGO', 'ADI', 'GFS', 'TXN', 'NXPI', 'MCHP', 'INTC', 'ON']);
    expect(breadth(close!.others)).toEqual({ fell: 3, level: 1, rose: 8 });
  });

  it('is not pulled up by one huge riser', () => {
    const [close] = againstIndustry(moved(2.4), alone(DRAWN), days(all({ ...DRAWN, MU: 90 })))!;
    expect(close!.middle).toBe(6);
  });

  it('names a company with no close that day, and never fills it from another', () => {
    const closes = all({ ...DRAWN, ARM: 5, WOLF: -5 });
    closes.set('ARM', without(moved(5), TO));
    closes.set('WOLF', without(moved(-5), BEFORE));
    const [close] = againstIndustry(moved(2.4), alone({ ...DRAWN, ARM: 0, WOLF: 0 }), days(closes))!;
    expect(close!.others).toHaveLength(12);
    expect(close!.middle).toBe(6);
    expect(close!.leftOut).toEqual([{ symbol: 'ARM', day: TO }, { symbol: 'WOLF', day: BEFORE }]);
  });

  it('goes back one session when over a fifth of the others have no close for the newest, and no further', () => {
    const late = new Map([...all(DRAWN)].map(([symbol, own], at) => [symbol, at < 3 ? without(own, TO) : own]));
    expect(againstIndustry(moved(2.4), alone(DRAWN), days(late))![0]!.to).toBe(BEFORE);
    const later = new Map([...late].map(([symbol, own], at) => [symbol, at < 3 ? without(own, BEFORE) : own]));
    expect(againstIndustry(moved(2.4), alone(DRAWN), days(later))).toBeNull();
  });

  it('never calls two sessions one: with no close the day before, that day is not used', () => {
    expect(againstIndustry(without(moved(2.4), BEFORE), alone(DRAWN), days(all(DRAWN)))).toBeNull();
  });

  it('counts two share classes once, by the one with both closes', () => {
    const closes = all({ ...DRAWN, AAA: 9, AAB: 9 });
    closes.set('AAA', without(moved(9), TO));
    const [close] = againstIndustry(moved(2.4), [...alone(DRAWN), ['AAA', 'AAB']], days(closes))!;
    expect(close!.others.filter(({ symbol }) => symbol.startsWith('AA'))).toEqual([{ symbol: 'AAB', tenths: 90 }]);
    expect(close!.leftOut).toEqual([]);
  });

  it('works each longer period out from its own first close, and leaves out a company listed since', () => {
    const start = SESSIONS.filter((day) => day <= '2026-09-30').at(-1)!;
    const closes = all(DRAWN);
    closes.set('NVDA', SESSIONS.map((day) => ({ day, close: day < '2026-11-02' ? null : 100 })));
    const views = againstIndustry(moved(2.4), alone(DRAWN), days(closes))!;
    expect(views.map(({ span }) => span)).toEqual(['close', '1M', '3M', '1Y']);
    const months = views.find(({ span }) => span === '3M')!;
    expect(months.from).toBe(start);
    expect(months.leftOut).toEqual([{ symbol: 'NVDA', day: start }]);
    expect(months.others).toHaveLength(11);
    expect(months.chart!.days[0]).toBe(start);
    expect(months.chart!.mine[0]).toBe(0);
    expect(months.chart!.mine.at(-1)).toBeCloseTo(2.4);
    expect(months.chart!.middle.at(-1)).toBeCloseTo(months.middle! / 10, 1);
  });

  it('draws no line across a day it has no close for', () => {
    const gap = SESSIONS.at(-10)!;
    const month = againstIndustry(without(moved(2.4), gap), alone(DRAWN), days(new Map([...all(DRAWN)].map(([symbol, own]) => [symbol, without(own, gap)]))))!.find(({ span }) => span === '1M')!;
    const at = month.chart!.days.indexOf(gap);
    expect(at).toBeGreaterThan(0);
    expect([month.chart!.mine[at], month.chart!.middle[at]]).toEqual([null, null]);
  });

  it('offers only the periods the stock itself has been listed for', () => {
    const listed = moved(2.4).map((one) => (one.day < '2026-11-16' ? { ...one, close: null } : one));
    expect(againstIndustry(listed, alone(DRAWN), days(all(DRAWN)))!.map(({ span }) => span)).toEqual(['close', '1M']);
  });

  it('gives no middle for a period fewer than five of them have', () => {
    const young = new Map([...all(DRAWN)].map(([symbol, own], at) => [symbol, at < 8 ? own.map((one) => (one.day < '2026-10-15' ? { ...one, close: null } : one)) : own]));
    const months = againstIndustry(moved(2.4), alone(DRAWN), days(young))!.find(({ span }) => span === '3M')!;
    expect(months).toMatchObject({ middle: null, ahead: null, chart: null });
    expect(months.others).toHaveLength(4);
  });
});

const fact = (symbol: string, cik: number, sic = '3674', readAt = '2026-12-28T00:00:00Z'): IndustryRow => ({ symbol, value: { cik, sic, industry: 'Semiconductors & Related Devices' }, read_at: readAt });
const ticker = (symbol: string, more: Partial<TickerSetting> = {}) => ({ symbol, isActive: true, ...more }) as TickerSetting;
const row = (symbol: string) => ({ symbol }) as SignalRow;

describe('who is in the industry', () => {
  const group = (facts: IndustryRow[], tickers = facts.map(({ symbol }) => ticker(symbol))) => industryGroup('AMD', tickers, [], facts, NOW);

  it('is the other US companies Lyra scans with the same SEC code, one entry a company', () => {
    const facts = [fact('AMD', 1), fact('AMDB', 1), fact('NVDA', 2), fact('BBB', 3), fact('BBA', 3), fact('FAR', 4, '7372'), fact('OLD', 5, '3674', '2026-10-01T00:00:00Z'), fact('CHP.AX', 6), fact('OFF', 7), fact('GONE', 8)];
    const tickers = facts.map(({ symbol }) => ticker(symbol, symbol === 'OFF' ? { scanEnabled: false } : symbol === 'GONE' ? { isActive: false } : {}));
    expect(group(facts, tickers)).toEqual({ industry: 'Semiconductors & Related Devices', peers: [['BBA', 'BBB'], ['NVDA']] });
  });

  it('is nothing when SEC names no industry for the stock', () => {
    expect(group([{ ...fact('AMD', 1), value: { cik: 1 } }, fact('NVDA', 2)])).toBeNull();
    expect(group([fact('NVDA', 2)])).toBeNull();
  });
});

describe('the read', () => {
  const facts = ['AMD', ...Object.keys(DRAWN)].map((symbol, at) => fact(symbol, at + 1));
  const tickers = facts.map(({ symbol }) => ticker(symbol));
  const signals = facts.map(({ symbol }) => row(symbol));
  const db = (answer: { data: unknown; error: unknown } = { data: facts, error: null }) => {
    const query = { select: () => query, eq: () => query, limit: () => query, then: (done: (result: unknown) => unknown) => Promise.resolve(answer).then(done) };
    return { from: () => query } as unknown as FactsDb;
  };
  const closes = all({ ...DRAWN, AMD: 2.4 });
  beforeEach(() => void prices.recentCloses.mockImplementation(async (symbol: string) => closes.get(symbol) ?? null));
  afterEach(() => {
    prices.recentCloses.mockReset();
    left.names = [];
  });

  it('gives the comparison, and says it is the last close only when it is', async () => {
    const answer = await readAgainstIndustry(db(), 'AMD', tickers, signals, NOW);
    expect(answer).toMatchObject({ state: 'ready', latest: true, views: [{ ahead: 18 }, {}, {}, {}] });
    // After Thursday's close, Wednesday's is no longer the last one.
    expect(await readAgainstIndustry(db(), 'AMD', tickers, signals, new Date('2026-12-31T23:00:00Z'))).toMatchObject({ state: 'ready', latest: false });
    expect(prices.recentCloses).toHaveBeenCalledWith('AMD', expect.any(Number), NOW.getTime(), { asRead: true, askAgain: true });
  });

  it('reads nothing for an ASX company', async () => {
    expect(await readAgainstIndustry(db(), 'BHP.AX', tickers, signals, NOW)).toEqual({ state: 'asx' });
    expect(prices.recentCloses).not.toHaveBeenCalled();
  });

  it('says how many there are when that is under five, and reads no price', async () => {
    expect(await readAgainstIndustry(db({ data: facts.slice(0, 4), error: null }), 'AMD', tickers, signals, NOW)).toMatchObject({ state: 'few', others: 3 });
    expect(prices.recentCloses).not.toHaveBeenCalled();
  });

  it('has failed, not found nothing, when the industries or too many prices did not come back', async () => {
    expect(await readAgainstIndustry(null, 'AMD', tickers, signals, NOW)).toEqual({ state: 'failed' });
    expect(await readAgainstIndustry(db({ data: null, error: { message: 'down' } }), 'AMD', tickers, signals, NOW)).toEqual({ state: 'failed' });
    prices.recentCloses.mockImplementation(async (symbol: string) => (['NVDA', 'MU', 'ON'].includes(symbol) ? null : closes.get(symbol)));
    expect(await readAgainstIndustry(db(), 'AMD', tickers, signals, NOW)).toEqual({ state: 'failed' });
    prices.recentCloses.mockRejectedValue(new Error('down'));
    expect(await readAgainstIndustry(db(), 'AMD', tickers, signals, NOW)).toEqual({ state: 'failed' });
  });

  it('does not count a company that has left the market, or say its prices did not load', async () => {
    left.names = ['MU'];
    prices.recentCloses.mockImplementation(async (symbol: string) => (symbol === 'MU' ? null : closes.get(symbol)));
    const answer = await readAgainstIndustry(db(), 'AMD', tickers, signals, NOW);
    expect(answer).toMatchObject({ state: 'ready', views: [{ leftOut: [] }, {}, {}, {}] });
    expect(answer.state === 'ready' && answer.views[0]!.others.map(({ symbol }) => symbol)).not.toContain('MU');
    expect(prices.recentCloses).not.toHaveBeenCalledWith('MU', expect.anything(), expect.anything(), expect.anything());
    const moves = await readIndustryMoves(db(), tickers, signals, NOW);
    expect(moves.AMD).toMatchObject({ of: 11 });
    expect(moves.MU).toBeUndefined();
  });

  it('has failed when one of just five did not come back, and is a small industry when one had no close', async () => {
    const six = { data: facts.slice(0, 6), error: null };
    prices.recentCloses.mockImplementation(async (symbol: string) => (symbol === 'MU' ? null : closes.get(symbol)));
    expect(await readAgainstIndustry(db(six), 'AMD', tickers, signals, NOW)).toEqual({ state: 'failed' });
    prices.recentCloses.mockImplementation(async (symbol: string) => (symbol === 'MU' ? without(moved(3.1), TO) : closes.get(symbol)));
    expect(await readAgainstIndustry(db(six), 'AMD', tickers, signals, NOW)).toMatchObject({ state: 'few', others: 4 });
  });

  it('gives Radar the same figure as the stock page, reads each name once and never asks again', async () => {
    const moves = await readIndustryMoves(db(), tickers, signals, NOW);
    expect(moves.AMD).toEqual({ ahead: 18, rose: 8, of: 12, day: TO, latest: true });
    expect(Object.keys(moves)).toHaveLength(13);
    expect(prices.recentCloses).toHaveBeenCalledTimes(13);
    expect(prices.recentCloses.mock.calls.every(([, , , how]) => how.asRead && !how.askAgain)).toBe(true);
    expect(await readIndustryMoves(null, tickers, signals, NOW)).toEqual({});
  });
});
