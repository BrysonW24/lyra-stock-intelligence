/**
 * P18's acceptance test, for the price a page shows: stale, empty, partial, duplicate and failed answers, on both
 * exchanges, over more than 20 sessions each side of a clock change, with holidays and short days. None may read as
 * the newest close.
 *
 * The sessions are written out by hand here, from each exchange's published hours, and not taken from
 * src/lib/market-calendar.ts, so a mistake in that calendar shows as a failure and not as agreement.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { asxCloseWindow, assessAsxCloses } from '@/lib/market/asx-close';
import { buildLiveSignal } from '@/lib/live-signals';
import { barPriceAsOf } from '@/lib/price-as-of';
import { dayInWords } from '@/lib/local-day';
import type { SignalRow } from '@/types/scanner';

vi.mock('@/lib/retired-symbols', () => ({ isRetired: async () => false }));

const HOUR = 3_600_000;
const MINUTE = 60_000;

interface Stretch {
  name: string;
  symbol: string;
  zone: string;
  from: string;
  to: string;
  /** Weekdays the exchange was shut. */
  shut: string[];
  /** The first session on the new clock, and hours from midnight UTC of its own day to the opening bell before and from it. */
  clockChange?: string;
  opens: [before: number, after: number];
  /** Hours from the opening bell to the close: a full day, and the days that end early. */
  full: number;
  short: Record<string, number>;
}

const NEW_YORK = { symbol: 'NVDA', zone: 'America/New_York', full: 6.5 };
const SYDNEY = { symbol: 'BHP.AX', zone: 'Australia/Sydney', full: 6 };

const STRETCHES: Stretch[] = [
  { ...NEW_YORK, name: 'New York, clocks forward on 8 March', from: '2026-02-23', to: '2026-03-27', shut: [], clockChange: '2026-03-09', opens: [14.5, 13.5], short: {} },
  {
    ...NEW_YORK, name: 'New York, clocks back on 1 November, Thanksgiving and Christmas', from: '2026-10-19', to: '2026-12-31', shut: ['2026-11-26', '2026-12-25'],
    clockChange: '2026-11-02', opens: [13.5, 14.5], short: { '2026-11-27': 3.5, '2026-12-24': 3.5 },
  },
  { ...SYDNEY, name: 'Sydney, clocks back on 5 April, and Easter', from: '2026-03-23', to: '2026-04-24', shut: ['2026-04-03', '2026-04-06'], clockChange: '2026-04-07', opens: [-1, 0], short: {} },
  { ...SYDNEY, name: 'Sydney, clocks forward on 4 October', from: '2026-09-14', to: '2026-10-30', shut: [], clockChange: '2026-10-05', opens: [0, -1], short: {} },
  {
    ...SYDNEY, name: 'Sydney, Christmas and New Year', from: '2026-11-30', to: '2027-01-08', shut: ['2026-12-25', '2026-12-28', '2027-01-01'],
    opens: [-1, -1], short: { '2026-12-24': 4 + 1 / 6, '2026-12-31': 4 + 1 / 6 },
  },
];

interface Session {
  day: string;
  open: number;
  close: number;
}

const nextDay = (day: string, by = 1) => new Date(Date.parse(`${day}T00:00:00Z`) + by * 24 * HOUR).toISOString().slice(0, 10);

function sessionsOf(stretch: Stretch): Session[] {
  const out: Session[] = [];
  for (let day = stretch.from; day <= stretch.to; day = nextDay(day)) {
    if ([0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay()) || stretch.shut.includes(day)) continue;
    const bell = stretch.clockChange && day < stretch.clockChange ? stretch.opens[0] : stretch.opens[1];
    const open = Date.parse(`${day}T00:00:00Z`) + bell * HOUR;
    out.push({ day, open, close: open + (stretch.short[day] ?? stretch.full) * HOUR });
  }
  return out;
}

type Bar = { stamp: number; close: number | null; high: number; low: number; volume: number };

/** A year of bars ending at session `at`: made-up days before the stretch, then its own. The closes wander, so no move is nought. */
function barsTo(sessions: Session[], at: number): Bar[] {
  const before = Array.from({ length: 240 }, (_, i) => sessions[0]!.open - (240 - i) * 24 * HOUR);
  return [...before, ...sessions.slice(0, at + 1).map((session) => session.open)].map((open, i) => {
    const close = 100 + 10 * Math.sin(i / 9) + i * 0.05;
    return { stamp: open / 1000, close, high: close + 1, low: close - 1, volume: 1_000_000 + 1000 * (i % 7) };
  });
}

const reply = (stretch: Stretch, session: Session, bars: Bar[]) => ({
  chart: {
    result: [{
      timestamp: bars.map((bar) => bar.stamp),
      meta: { exchangeTimezoneName: stretch.zone, currency: 'USD', currentTradingPeriod: { regular: { start: session.open / 1000, end: session.close / 1000 } } },
      indicators: { quote: [{ close: bars.map((bar) => bar.close), high: bars.map((bar) => bar.high), low: bars.map((bar) => bar.low), volume: bars.map((bar) => bar.volume) }] },
    }],
  },
});

/** What the page would hold at `now`, had the source answered with this. */
async function read(symbol: string, now: number, answer: { body?: unknown; status?: number; fails?: boolean }): Promise<Partial<SignalRow> | null> {
  vi.setSystemTime(now);
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (answer.fails) throw new Error('no answer');
    return new Response(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body ?? null), { status: answer.status ?? 200, headers: { date: new Date(now).toUTCString() } });
  }));
  return buildLiveSignal(symbol);
}

/** The mark beside the price: "close, Wed 9 Dec", and whether it is called old. */
const markOf = (row: Partial<SignalRow>, symbol: string, now: number) =>
  barPriceAsOf({ symbol, stamp: row.lastUpdated, priceDay: row.priceDay, priceFinal: row.priceFinal }, new Date(now));

const moveOf = (bars: Bar[], from = bars.length - 2) => ((bars.at(-1)!.close! - bars[from]!.close!) / bars[from]!.close!) * 100;

/** Past the close and the closing auction, when a day's close can be trusted. */
const SETTLED = 31 * MINUTE;

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe.each(STRETCHES)('$name', (stretch) => {
  const sessions = sessionsOf(stretch);
  const { symbol } = stretch;
  /** Every session with two before it in the stretch. */
  const each = sessions.map((session, at) => ({ session, at, now: session.close + SETTLED, bars: barsTo(sessions, at) })).slice(2);

  it('holds at least 20 sessions', () => {
    expect(each.length).toBeGreaterThanOrEqual(20);
  });

  it('a whole answer reads as the close of its own day, from the closing auction until the next session', async () => {
    for (const { session, at, now, bars } of each) {
      const row = (await read(symbol, now, { body: reply(stretch, session, bars) }))!;
      expect(row, session.day).toMatchObject({ priceDay: session.day, scoredDay: session.day, priceFinal: true });
      expect(row.priceBehind, session.day).toBeUndefined();
      expect(row.priceChange1d, session.day).toBeCloseTo(moveOf(bars), 9);
      expect(markOf(row, symbol, now), session.day).toEqual({ label: `close, ${dayInWords(session.day)}`, stale: false });
      // Weekends and holidays do not make it old; the next session's close does not either, and the one after it does.
      const [next, after] = [sessions[at + 1], sessions[at + 2]];
      if (next) expect(markOf(row, symbol, next.close)!.stale, session.day).toBe(false);
      if (after) expect(markOf(row, symbol, after.open)!.stale, session.day).toBe(true);
    }
  });

  it('a price from a session still open is never called a close, and the score stays on the day before', async () => {
    for (const { session, at, bars } of each) {
      for (const now of [session.open + 2 * HOUR, session.close - MINUTE]) {
        const row = (await read(symbol, now, { body: reply(stretch, session, bars) }))!;
        expect(row, session.day).toMatchObject({ priceDay: session.day, priceFinal: false, scoredDay: sessions[at - 1]!.day });
        expect(markOf(row, symbol, now)!.label, session.day).not.toMatch(/^close/);
      }
    }
  });

  it('STALE: an answer that stops a session short names the older day, and two short is called old', async () => {
    for (const { session, at, now, bars } of each) {
      const one = (await read(symbol, now, { body: reply(stretch, session, bars.slice(0, -1)) }))!;
      expect(one.priceDay, session.day).toBe(sessions[at - 1]!.day);
      expect(markOf(one, symbol, now)!.label, session.day).toBe(`close, ${dayInWords(sessions[at - 1]!.day)}`);
      const two = (await read(symbol, now, { body: reply(stretch, session, bars.slice(0, -2)) }))!;
      expect(markOf(two, symbol, now), session.day).toEqual({ label: `close, ${dayInWords(sessions[at - 2]!.day)}`, stale: true });
    }
  });

  it('EMPTY: an answer with no prices in it gives no price', async () => {
    for (const { session, now } of each) {
      const body = reply(stretch, session, []);
      for (const empty of [body, { chart: { result: [] } }, { chart: { result: null, error: { code: 'Not Found' } } }, {}, null]) {
        expect(await read(symbol, now, { body: empty }), session.day).toBeNull();
      }
    }
  });

  it('PARTIAL: a day sent without its close is said to be missing, and no move is measured across a gap', async () => {
    for (const { session, at, now, bars } of each) {
      const blank = [...bars.slice(0, -1), { ...bars.at(-1)!, close: null }];
      const row = (await read(symbol, now, { body: reply(stretch, session, blank) }))!;
      expect(row, session.day).toMatchObject({ priceBehind: true, priceDay: sessions[at - 1]!.day, scoredThrough: sessions[at - 1]!.day });
      expect(markOf(row, symbol, now)!.label, session.day).toBe(`close, ${dayInWords(sessions[at - 1]!.day)}`);

      const hole = [...bars.slice(0, -2), bars.at(-1)!];
      const gap = (await read(symbol, now, { body: reply(stretch, session, hole) }))!;
      expect(gap.priceDay, session.day).toBe(session.day);
      expect(gap.priceChange1d, session.day).toBeNaN();
      expect(gap.dailyComparison, session.day).toBeNull();
    }
  });

  it('DUPLICATE: a day sent twice is one day, with the same move and score as when it is sent once', async () => {
    for (const { session, now, bars } of each) {
      const once = (await read(symbol, now, { body: reply(stretch, session, bars) }))!;
      const last = bars.at(-1)!;
      // The same bar again, and the source's own way: the day's bar, then its latest trade as a bar of its own.
      // That trade can come as one price with its own few shares, or none: the day's range and volume stay the day's.
      const trade = { stamp: session.close / 1000, close: last.close, high: last.close!, low: last.close! };
      for (const again of [last, { ...last, stamp: session.close / 1000 }, { ...trade, volume: 100 }, { ...trade, volume: 0 }]) {
        const twice = (await read(symbol, now, { body: reply(stretch, session, [...bars, again]) }))!;
        expect(twice.priceDay, session.day).toBe(session.day);
        expect(twice.priceChange1d, session.day).toBeCloseTo(moveOf(bars), 9);
        expect(twice.score, session.day).toBe(once.score);
        expect(twice.dailyComparison, session.day).toEqual(once.dailyComparison);
        expect(twice.volumeRatio, session.day).toBe(once.volumeRatio);
        expect(twice.distanceFromLow, session.day).toBe(once.distanceFromLow);
      }
      // The day before, twice.
      const earlier = (await read(symbol, now, { body: reply(stretch, session, [...bars.slice(0, -1), bars.at(-2)!, last]) }))!;
      expect(earlier.priceChange1d, session.day).toBeCloseTo(moveOf(bars), 9);
      expect(earlier.score, session.day).toBe(once.score);
    }
  });

  it('FAILED: a refusal, a page that is not prices and no answer at all give no price', async () => {
    for (const { session, now, bars } of each) {
      const body = reply(stretch, session, bars);
      for (const answer of [{ body, status: 429 }, { body, status: 500 }, { body: '<html>Try later</html>' }, { fails: true }]) {
        expect(await read(symbol, now, answer), session.day).toBeNull();
      }
    }
  });
});

describe.each(STRETCHES.filter((stretch) => stretch.zone === SYDNEY.zone))("Australia's own end-of-day feed. $name", (stretch) => {
  const sessions = sessionsOf(stretch);
  const each = sessions.map((session, at) => ({ session, prior: sessions[at - 1]!, before: sessions[at - 2]! })).slice(2);
  const row = (day: string, close: number) => ({ date: day, close, code: 'BHP', currency: 'AUD' });

  it('asks for the right two sessions every evening and next morning, and takes nothing else for them', () => {
    for (const { session, prior, before } of each) {
      const evening = new Date(session.open + 8.5 * HOUR);
      const window = asxCloseWindow(evening)!;
      expect(window, session.day).toMatchObject({ day: session.day, session: session.day, previous: prior.day });
      expect(asxCloseWindow(new Date(session.open + 22 * HOUR)), session.day).toMatchObject({ session: session.day, previous: prior.day });
      // In the afternoon the day's close is not asked for yet.
      expect(asxCloseWindow(new Date(session.open + 7 * HOUR)), session.day).toMatchObject({ session: prior.day, previous: before.day });

      const judge = (rows: unknown) => assessAsxCloses('BHP.AX', window, rows, evening.toISOString());
      const [newest, last, older] = [row(session.day, 42), row(prior.day, 41), row(before.day, 40)];
      expect(judge([older, last, newest]), session.day).toMatchObject({ closes: { latest: { session: session.day, close: 42 }, prior: { session: prior.day, close: 41 } } });
      expect(judge([older, last]), session.day).toEqual({ refused: 'missing-latest' }); // stale
      expect(judge([]), session.day).toEqual({ refused: 'empty' });
      expect(judge([older, newest]), session.day).toEqual({ refused: 'missing-prior' }); // partial
      expect(judge([last, { ...newest, close: null }]), session.day).toEqual({ refused: 'invalid-close' });
      expect(judge([last, newest, newest]), session.day).toEqual({ refused: 'duplicate' });
      expect(judge(null), session.day).toEqual({ refused: 'unavailable' }); // failed
      expect(judge({ message: 'Try later' }), session.day).toEqual({ refused: 'malformed' });
    }
  });
});
