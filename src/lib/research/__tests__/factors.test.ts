import { describe, expect, it } from 'vitest';
import type { WorldInstrument } from '@/lib/world/instruments';
import type { StoredSeries } from '@/lib/world/stored';
import { FACTORS, closingBars, companyFactors, deepestFall, factorCoverage, place, readStoredFactors, type Factor, type StoredFactors } from '../factors';
import { rank } from '../rank';

const NOW = new Date('2026-12-30T22:30:00Z');
const SYMBOLS = ['A', 'B', 'C', 'D', 'E', 'F'];
/** Nothing stored, and every read answered. */
const EMPTY: StoredFactors = { symbols: SYMBOLS, scores: [], company: [], funds: [], insiders: [], research: [], sessions: new Map(), news: [], industries: [], closes: [] };
const NOT_READ: StoredFactors = { symbols: SYMBOLS, scores: null, company: null, funds: null, insiders: null, research: null, sessions: null, news: null, industries: null, closes: null };

const readingsOf = (factor: Factor, stored: Partial<StoredFactors>, instruments?: readonly WorldInstrument[]) =>
  Object.fromEntries(companyFactors({ ...EMPTY, ...stored }, NOW, instruments).map((row) => [row.symbol, row.readings[FACTORS.indexOf(factor)]!]));
const valuesOf = (...args: Parameters<typeof readingsOf>) => Object.values(readingsOf(...args)).map((reading) => reading.value);
/** One row a company, from a list of figures in the order of SYMBOLS. */
const each = <T,>(figures: readonly number[], row: (symbol: string, figure: number) => T) => figures.map((figure, i) => row(SYMBOLS[i]!, figure));
const LADDER = [-1, -0.6, -0.2, 0.2, 0.6, 1];

describe('place', () => {
  it('is the share of the others below, less the share above', () => {
    expect([10, 20, 30, 40, 50, 60].map((v, _, all) => place(v, all))).toEqual(LADDER.map((v) => expect.closeTo(v, 10)));
  });
  it('gives equal figures one place, whatever their size', () => {
    expect([0, 0, 0, 0, 0, 9].map((v, _, all) => place(v, all))).toEqual([-0.2, -0.2, -0.2, -0.2, -0.2, 1]);
    expect(place(7, [7, 7, 7, 7, 7, 7])).toBe(0);
  });
  it('gives none with fewer than five others', () => {
    expect(place(1, [1, 2, 3, 4, 5])).toBeNull();
  });
});

describe('the nine factors', () => {
  it('come in the order rank.ts weighs them, and go straight into it', () => {
    const rows = companyFactors({ ...EMPTY, scores: each([10, 20, 30, 40, 50, 60], (symbol, score) => ({ symbol, scored_day: '2026-12-30', score })) }, NOW);
    expect(rows[0]!.readings.map((reading) => reading.factor)).toEqual(['technical', 'financial', 'funds', 'insiders', 'awards', 'chain', 'theme', 'news', 'downside']);
    const ranked = rank(rows, 'recovery');
    expect(ranked[0]).toMatchObject({ symbol: 'F', score: 77.5, coverage: 55 });
  });

  it('says a failed read apart from nothing held', () => {
    expect(new Set(companyFactors(NOT_READ, NOW).flatMap((row) => row.readings.map((r) => r.missing)))).toEqual(new Set(['not-read']));
    expect(readingsOf('news', {}).A).toEqual({ factor: 'news', source: 'Stored headlines, tone scored by Lyra', asOf: null, publicOn: null, readAt: null, value: null, figures: {}, missing: 'not-collected' });
  });

  it('gives no value when too few companies can be compared, and keeps the figure', () => {
    const scores = each([10, 20], (symbol, score) => ({ symbol, scored_day: '2026-12-30', score }));
    expect(readingsOf('technical', { scores }).A).toMatchObject({ value: null, missing: 'not-collected', figures: { score: 10 } });
  });

  it('technical: the newest daily score with its own day, and none past a week', () => {
    const scores = each([10, 20, 30, 40, 50, 60], (symbol, score) => ({ symbol, scored_day: '2026-12-30', score }));
    const old = [{ symbol: 'A', scored_day: '2026-12-29', score: 99 }];
    expect(valuesOf('technical', { scores: [...scores, ...old] })).toEqual(LADDER.map((v) => expect.closeTo(v, 10)));
    const stale = readingsOf('technical', { symbols: [...SYMBOLS, 'G'], scores: [...scores, { symbol: 'G', scored_day: '2026-12-22', score: 99 }] });
    expect(stale.G).toMatchObject({ value: null, missing: 'too-old', asOf: '2026-12-22' });
    // The old figure takes no place from the others.
    expect(stale.F!.value).toBe(1);
    // A week old to the day still counts.
    expect(readingsOf('technical', { scores: [...scores.slice(1), { symbol: 'A', scored_day: '2026-12-23', score: 99 }] }).A).toMatchObject({ value: 1, asOf: '2026-12-23', publicOn: '2026-12-23', readAt: null });
  });

  it('technical: a day with no score, or behind, is no score, and takes none from an earlier day', () => {
    const scores = each([10, 20, 30, 40, 50, 60], (symbol, score) => ({ symbol, scored_day: '2026-12-29', score }));
    const gaps = [{ symbol: 'A', scored_day: null, score: null }, { symbol: 'B', scored_day: '2026-12-30', score: null }];
    const read = readingsOf('technical', { symbols: [...SYMBOLS, 'G'], scores: [...scores, ...gaps, { symbol: 'G', scored_day: '2026-12-30', score: null }] });
    expect(read.A).toMatchObject({ asOf: '2026-12-29', figures: { score: 10 } });
    expect(read.B).toMatchObject({ asOf: '2026-12-29', figures: { score: 20 } });
    expect(read.G).toMatchObject({ value: null, missing: 'not-collected', asOf: null, figures: {} });
    expect(read.F!.value).toBe(1);
  });

  it('financial: the mean of the two places, and none from half of it', () => {
    const company = SYMBOLS.map((symbol, i) => ({ symbol, snapshot_date: '2026-12-30', read_at: '2026-12-30T22:15:54+00:00', revenue_growth_yoy: String(i), operating_margin: 10 - i }));
    expect(valuesOf('financial', { company })).toEqual(SYMBOLS.map(() => expect.closeTo(0, 10)));
    const half = readingsOf('financial', { symbols: [...SYMBOLS, 'G'], company: [...company, { symbol: 'G', snapshot_date: '2026-12-30', read_at: '2026-12-30T22:15:54+00:00', revenue_growth_yoy: 50, operating_margin: null }] });
    expect(half.G).toMatchObject({ value: null, missing: 'not-collected' });
  });

  it('funds: each fund counts once from its newest checked filing, holding is nought, and an unnamed company has none', () => {
    const line = (symbol: string, action: string, more = {}) => ({ cusip: symbol, symbol, name: symbol, weight_pct: null, action, comparison_verified: true, ...more });
    const filing = (manager_id: string, period_end: string, positions: ReturnType<typeof line>[]) => ({ manager_id, period_end, filing_date: manager_id === 'one' ? '2026-11-14' : '2026-11-16', fetched_at: manager_id === 'one' ? '2026-12-02T04:00:00+00:00' : '2026-11-17T04:00:00+00:00', positions });
    const funds = [
      filing('one', '2026-09-30', [line('A', 'new'), line('A', 'increase'), line('B', 'hold'), line('C', 'exit', { comparison_only: true }), line('H', 'increase', { comparison_verified: false })]),
      filing('two', '2026-09-30', [line('A', 'increase'), line('D', 'reduce', { comparison_only: true }), line('E', 'hold'), line('F', 'increase')]),
      filing('two', '2026-06-30', [line('F', 'exit')]),
      filing('three', '2025-09-30', [line('F', 'exit')]),
      // The quarter had ended, and nobody could read this yet.
      { ...filing('four', '2026-09-30', [line('F', 'exit')]), filing_date: '2027-01-04' },
    ];
    const read = readingsOf('funds', { symbols: [...SYMBOLS, 'G', 'H'], funds });
    expect(SYMBOLS.map((symbol) => read[symbol]!.figures.netFunds)).toEqual([2, 0, -1, -1, 0, 1]);
    // The latest filing day and the latest read, from whichever fund each came.
    expect(read.A).toMatchObject({ value: 1, asOf: '2026-09-30', publicOn: '2026-11-16', readAt: '2026-12-02T04:00:00.000Z' });
    expect(read.G).toMatchObject({ value: null, missing: 'not-applicable' });
    // Named, and the change was never checked.
    expect(read.H).toMatchObject({ value: null, missing: 'not-collected' });
  });

  it('insiders: planned sales are left out, no trades is nought, and it goes stale after two weeks', () => {
    const row = (symbol: string, sums: number[] | null, read_at = '2026-12-29T06:45:00Z') => ({ symbol, as_of: '2026-12-29', read_at, value: { months: sums ? { '2026-11': { o: sums } } : {} } });
    const insiders = [row('A', [0, 500, 0]), row('B', [0, 500, 500]), row('C', null), row('D', [100, 300, 200]), row('E', [300, 100, 0]), row('F', [900, 0, 0]), row('G', [900, 0, 0], '2026-12-10T06:45:00Z')];
    const read = readingsOf('insiders', { symbols: [...SYMBOLS, 'G'], insiders });
    expect(SYMBOLS.map((symbol) => read[symbol]!.figures.balance)).toEqual([-1, 0, 0, 0, 0.5, 1]);
    expect(SYMBOLS.map((symbol) => read[symbol]!.value)).toEqual([-1, -0.2, -0.2, -0.2, 0.6, 1].map((v) => expect.closeTo(v, 10)));
    expect(read.G).toMatchObject({ value: null, missing: 'too-old' });
  });

  it('insiders: filings Lyra has not read are not nought, and neither is a company whose insiders file nothing with SEC', () => {
    const at = { as_of: '2026-12-29', read_at: '2026-12-29T06:45:00Z' };
    const strips = each([500, 400, 300, 200, 100, 0], (symbol, sold) => ({ symbol, ...at, value: { months: { '2026-11': { o: [0, sold, 0] } } } }));
    const insiders = [
      ...strips,
      // What the worker used to store for every foreign company, whatever it had filed: no value, and so no day.
      { symbol: 'G', as_of: null as unknown as string, read_at: at.read_at, value: null },
      { symbol: 'H', ...at, value: { v: 2, none_filed: true } },
      { symbol: 'I', as_of: '2026-12-10', read_at: '2026-12-10T06:45:00Z', value: { v: 2, none_filed: true } },
    ];
    const companies = companyFactors({ ...EMPTY, symbols: [...SYMBOLS, 'G', 'H', 'I', 'J'], insiders }, NOW);
    const read = Object.fromEntries(companies.map((row) => [row.symbol, row.readings[FACTORS.indexOf('insiders')]!]));
    // A year with no trade is read, and is nought.
    expect(read.F).toMatchObject({ figures: { balance: 0, boughtUsd: 0, soldUsd: 0 }, missing: null });
    expect(read.G).toMatchObject({ value: null, figures: {}, missing: 'not-collected', asOf: null, readAt: null });
    expect(read.J).toMatchObject({ value: null, figures: {}, missing: 'not-collected' });
    expect(read.H).toMatchObject({ value: null, figures: {}, missing: 'not-applicable', asOf: '2026-12-29', publicOn: null, readAt: '2026-12-29T06:45:00.000Z' });
    expect(read.I).toMatchObject({ value: null, missing: 'too-old', asOf: '2026-12-10' });
    // None of the four is placed among the six that were read, so they move nobody's place.
    expect(SYMBOLS.map((symbol) => read[symbol]!.value)).toEqual([-0.2, -0.2, -0.2, -0.2, -0.2, 1].map((v) => expect.closeTo(v, 10)));
    expect(factorCoverage(companies)[3]).toEqual({ factor: 'insiders', measured: 6, missing: { 'not-collected': 2, 'not-applicable': 1, 'too-old': 1 } });
  });

  it('awards: dollars against the company\'s size, none won is measured, and an unmatched company is not nought', () => {
    const row = (symbol: string, usd: number | null, market_cap = 1000, predicted_at = '2026-12-29T22:24:00Z') => ({ symbol, predicted_at, market_cap, domains: [{ key: 'government', subsignals: usd === null ? [] : [{ name: 'contract_value_usd', value: usd }] }] });
    const research = [row('A', 0), row('B', 0), row('C', 0), row('D', 50, 100_000), row('E', 10), row('F', 20), row('F', null, 1000, '2026-12-30T22:24:00Z'), row('G', null)];
    const read = readingsOf('awards', { symbols: [...SYMBOLS, 'G'], research });
    expect(SYMBOLS.map((symbol) => read[symbol]!.value)).toEqual([-0.6, -0.6, -0.6, 0.2, 0.6, 1].map((v) => expect.closeTo(v, 10)));
    // The latest run that knew the total, with that run's own day.
    expect(read.F!.asOf).toBe('2026-12-29');
    expect(read.G).toMatchObject({ value: null, missing: 'not-collected', asOf: null });
  });

  it('awards: a search that found no record keeps its day, and one never run, or run too long ago, has none', () => {
    const row = (symbol: string, contract_search: string | null, predicted_at: string) => ({ symbol, predicted_at, market_cap: 1000, domains: [], contract_search });
    const read = readingsOf('awards', { research: [row('A', 'no-match', '2026-12-28T22:24:00Z'), row('A', null, '2026-12-29T22:24:00Z'), row('B', null, '2026-12-29T22:24:00Z'), row('C', 'no-match', '2026-11-01T22:24:00Z')] });
    expect(['A', 'B', 'C', 'D'].map((symbol) => [read[symbol]!.missing, read[symbol]!.asOf])).toEqual([['not-collected', '2026-12-28'], ['not-collected', null], ['not-collected', null], ['not-collected', null]]);
  });

  it('keeps a matched zero without market value out of both no-match and peer comparisons', () => {
    const miss = { symbol: 'A', predicted_at: '2026-12-28T00:00:00Z', market_cap: null, domains: [], contract_search: 'no-match' };
    const hit = { symbol: 'A', predicted_at: '2026-12-29T00:00:00Z', market_cap: null,
      domains: [{ key: 'government', subsignals: [{ name: 'contract_value_usd', value: 0 }] }] };
    const peers = SYMBOLS.slice(1).map((symbol) => ({ ...hit, symbol, market_cap: 1000 }));
    const read = readingsOf('awards', { research: [miss, hit, ...peers] });
    expect(read.A).toMatchObject({ asOf: '2026-12-29', value: null, missing: 'not-collected', figures: { awardsUsd: 0 } });
    const expired = { ...hit, market_cap: 1000, predicted_at: '2026-10-01T00:00:00Z' };
    expect(readingsOf('awards', { research: [expired] }).A).toMatchObject({ missing: 'too-old' });
    for (const research of [[expired, hit], [hit, expired]]) {
      expect(readingsOf('awards', { research }).A).toMatchObject({
        asOf: '2026-12-29', value: null, missing: 'not-collected', figures: { awardsUsd: 0 },
      });
    }
    expect(read.B!.value).toBeNull();
    expect(readingsOf('awards', { research: [{ ...miss, predicted_at: '2026-12-31T00:00:00Z' }] }).A!.asOf).toBeNull();
  });

  describe('chain and theme', () => {
    const stock = (symbol: string, themes: string[]) => ({ symbol, kind: 'stock', themes }) as unknown as WorldInstrument;
    const instruments = [...SYMBOLS.map((symbol) => stock(symbol, ['chips', 'ai-memory'])), stock('X', ['quantum'])];
    const day = (iso: string) => Date.parse(`${iso}T12:00:00Z`) / 1000;
    const series = (last: number, first = '2026-10-02', latest = '2026-12-30'): StoredSeries => ({ latest, bars: { closes: [100, 100 + last], times: [day(first), day(latest)], timezone: 'UTC', period: null } });
    const sessions = new Map(each([0, 10, 20, 30, 40, 50], (symbol, last) => [symbol, series(last)] as const));

    it('give everyone in a group its one figure, with the others\' moves kept beside it', () => {
      const read = readingsOf('chain', { symbols: [...SYMBOLS, 'X', 'Z'], sessions }, instruments);
      expect(read.A!.figures.othersMovedPct).toBeCloseTo(30, 10);
      expect(read.F!.figures.othersMovedPct).toBeCloseTo(20, 10);
      // Placed by the others' moves, the one that rose most would be last.
      expect(SYMBOLS.map((symbol) => read[symbol]!.figures.groupMovedPct)).toEqual(SYMBOLS.map(() => 25));
      expect(SYMBOLS.map((symbol) => read[symbol]!.value)).toEqual(SYMBOLS.map(() => 0));
      // X is in the list on no link, and Z is not in the list. Nobody has looked, so neither is a true absence.
      for (const symbol of ['X', 'Z']) expect(read[symbol]).toMatchObject({ value: null, missing: 'not-collected', figures: {} });
      expect(readingsOf('theme', { symbols: ['X'], sessions }, instruments).X).toMatchObject({ value: null, missing: 'not-collected' });
    });

    it('leave out a neighbour with a short or old history', () => {
      const uneven = new Map(sessions).set('E', series(900, '2026-12-01')).set('F', series(900, '2026-10-02', '2026-12-10'));
      expect(readingsOf('chain', { sessions: uneven }, instruments).A!.figures.othersMovedPct).toBeCloseTo(20, 10);
    });

    it('theme: everyone in a theme has its one figure and place, however each did', () => {
      const cyber = ['U', 'V', 'W', 'Y'];
      const listed = [...instruments, ...cyber.map((symbol) => stock(symbol, ['cyber']))];
      const both = new Map([...sessions, ...[30, 60, 40, 50].map((last, i) => [cyber[i]!, series(last)] as const)]);
      const read = readingsOf('theme', { symbols: [...SYMBOLS, ...cyber], sessions: both }, listed);
      expect(SYMBOLS.map((symbol) => read[symbol]!.figures.groupMovedPct)).toEqual(SYMBOLS.map(() => 25));
      expect(new Set(SYMBOLS.map((symbol) => read[symbol]!.value)).size).toBe(1);
      expect(new Set(cyber.map((symbol) => read[symbol]!.value)).size).toBe(1);
      expect(read.U!.figures.groupMovedPct).toBe(45);
      expect(read.U!.value).toBeGreaterThan(read.F!.value!);
    });

    it('joins a company to the row of its other ticker', () => {
      const listed = [...instruments.slice(0, 5), { ...instruments[5]!, symbol: 'F.AS', alsoListed: ['F'] }, instruments[6]!];
      const home = new Map([...sessions].map(([symbol, one]) => [symbol === 'F' ? 'F.AS' : symbol, one] as const));
      const read = readingsOf('theme', { sessions: home }, listed);
      expect(read.F!.figures).toEqual(readingsOf('theme', { sessions }, instruments).F!.figures);
      // Its own home listing is not one of the others.
      expect(read.F!.figures.othersMovedPct).toBeCloseTo(20, 10);
    });
  });

  describe('theme: a company in no theme', () => {
    const bar = (symbol: string, last: number, first = '2026-10-02') => [[first, 100], ['2026-12-30', 100 + last]].map(([date, close]) => ({ symbol, candle_time: `${date}T19:30:00Z`, close: close! }));
    const window = new Map<string, StoredSeries>([['^IDX', { latest: '2026-12-30', bars: { closes: [1, 1], times: [Date.parse('2026-10-02T12:00:00Z') / 1000, Date.parse('2026-12-30T12:00:00Z') / 1000], timezone: 'UTC', period: null } }]]);
    const inMedia = (symbols: readonly string[]) => symbols.map((symbol) => ({ symbol, industry: 'Media' }));
    const closes = [0, 10, 20, 30, 40, 50].flatMap((last, i) => bar(SYMBOLS[i]!, last));

    it('takes how far its industry moved, the same for everyone in it', () => {
      const read = readingsOf('theme', { sessions: window, closes, industries: inMedia(SYMBOLS) }, []);
      expect(read.A).toMatchObject({ value: 0, missing: null, asOf: '2026-12-30', publicOn: '2026-12-30' });
      expect(read.A!.figures).toEqual({ groupMovedPct: expect.closeTo(25, 10), othersMovedPct: expect.closeTo(30, 10), industryOthers: 5 });
      expect(read.F!.value).toBe(0);
    });

    it('has none with fewer than five others, or with no industry held', () => {
      const read = readingsOf('theme', { sessions: window, closes, industries: [...inMedia(SYMBOLS.slice(0, 5)), { symbol: 'F', industry: null }] }, []);
      expect(read.A).toMatchObject({ value: null, missing: 'not-collected', figures: {} });
      expect(read.F).toMatchObject({ value: null, missing: 'not-collected', figures: {} });
    });

    it('counts two listings of one company once, and leaves out a short history', () => {
      const symbols = [...SYMBOLS, 'G', 'H'];
      const stored = { symbols, sessions: window, closes: [...closes, ...bar('G', 900), ...bar('H', 900, '2026-12-01')], industries: inMedia(symbols) };
      const joined = [{ symbol: 'F', kind: 'stock', alsoListed: ['G'] }] as unknown as WorldInstrument[];
      expect(readingsOf('theme', stored, joined).A!.figures).toMatchObject({ groupMovedPct: expect.closeTo(25, 10), industryOthers: 5 });
      // Neither listing counts the other among its others.
      expect(readingsOf('theme', stored, joined).G!.figures).toMatchObject({ othersMovedPct: expect.closeTo(20, 10), industryOthers: 5 });
    });

    it('is unread, not missing, when the industries or the prices did not load', () => {
      expect(readingsOf('theme', { sessions: window, closes, industries: null }, []).A!.missing).toBe('not-read');
      expect(readingsOf('theme', { sessions: window, closes: null, industries: inMedia(SYMBOLS) }, []).A!.missing).toBe('not-read');
    });
  });

  it('news: the average of the ten days Lyra keeps, with the newest headline\'s day', () => {
    const news = [
      ...each([-1, -0.5, 0, 0.25, 0.5, 1], (ticker, sentiment_score) => ({ ticker, published_at: '2026-12-21T10:00:00+00:00', created_at: '2026-12-21T11:00:00+00:00', sentiment_score })),
      { ticker: 'A', published_at: '2026-12-28T10:00:00+00:00', created_at: '2026-12-28T12:00:00+00:00', sentiment_score: 0.5 },
      { ticker: 'F', published_at: '2026-12-20T10:00:00+00:00', created_at: '2026-12-20T12:00:00+00:00', sentiment_score: -1 },
      { ticker: 'F', published_at: '2027-01-02T10:00:00+00:00', created_at: '2027-01-02T12:00:00+00:00', sentiment_score: -1 },
    ];
    const read = readingsOf('news', { news });
    expect(read.A).toMatchObject({ figures: { averageTone: -0.25, headlines: 2 }, asOf: '2026-12-28', publicOn: '2026-12-28', readAt: '2026-12-28T12:00:00.000Z' });
    expect(read.F).toMatchObject({ value: 1, figures: { averageTone: 1, headlines: 1 } });
  });

  it('downside: the smallest fall is best, and a shorter life is not compared', () => {
    expect(deepestFall([100, 50, 200, 120, 210])).toBeCloseTo(-50, 10);
    expect(deepestFall([1, 2, 3])).toBe(0);
    const bars = (symbol: string, fall: number, first = '2026-07-06T19:30:00Z') => [100, 100 - fall, 300].map((close, i) => ({ symbol, close, candle_time: [first, '2026-12-28T20:30:00Z', '2026-12-30T20:30:00Z'][i]! }));
    const closes = [...each([60, 50, 40, 30, 20, 10], bars).flat(), ...bars('G', 1, '2026-10-01T19:30:00Z')].reverse();
    const read = readingsOf('downside', { symbols: [...SYMBOLS, 'G'], closes });
    expect(SYMBOLS.map((symbol) => read[symbol]!.value)).toEqual(LADDER.map((v) => expect.closeTo(v, 10)));
    expect(read.G).toMatchObject({ value: null, missing: 'not-applicable' });
  });

  it('downside: a split is not a fall, though closes from before the scanner\'s days are still on the old shares', () => {
    const rising = (symbol: string) => [['2026-07-06T19:30:00Z', 100], ['2026-12-30T20:30:00Z', 110]].map(([candle_time, close]) => ({ symbol, candle_time: candle_time as string, close: close as number }));
    // Ten new shares for one in August: the scanner rewrote its own days, and May keeps the old price.
    const closes = [{ symbol: 'A', candle_time: '2026-05-04T19:30:00Z', close: 950 }, ...SYMBOLS.flatMap(rising)];
    const read = readingsOf('downside', { closes });
    expect(read.A).toMatchObject({ value: 0, figures: { deepestFallPct: 0 }, missing: null });
    // The old close does not make the others look too new to compare, either.
    expect(read.B).toMatchObject({ value: 0, missing: null });
  });

  it('dates insiders by the day filed, not the day read, and leaves unknown days empty', () => {
    const insiders = [
      { symbol: 'A', as_of: '2026-12-29', read_at: '2026-12-29T06:45:00Z', value: { months: {}, latest: [['d', 's', '2026-11-18', 5, 1, 'x', 0], ['o', 's', '2026-12-23', 5, 1, 'x', 1]] } },
      { symbol: 'B', as_of: '2026-12-29', read_at: '2026-12-29T06:45:00Z', value: { months: {}, latest: [] } },
    ];
    const read = readingsOf('insiders', { insiders });
    expect(read.A).toMatchObject({ asOf: '2026-12-29', publicOn: '2026-12-23', readAt: '2026-12-29T06:45:00.000Z' });
    expect(read.B).toMatchObject({ asOf: '2026-12-29', publicOn: null });
    const company = [{ symbol: 'A', snapshot_date: '2026-12-30', read_at: null, revenue_growth_yoy: 1, operating_margin: 1 }];
    expect(readingsOf('financial', { company }).A).toMatchObject({ asOf: '2026-12-30', publicOn: null, readAt: null });
  });

  it('counts who has each factor, and why the rest do not', () => {
    const scores = each([10, 20, 30, 40, 50, 60], (symbol, score) => ({ symbol, scored_day: '2026-12-30', score }));
    const coverage = factorCoverage(companyFactors({ ...EMPTY, symbols: [...SYMBOLS, 'G'], scores, news: null }, NOW));
    expect(coverage[0]).toEqual({ factor: 'technical', measured: 6, missing: { 'not-collected': 1 } });
    expect(coverage[7]).toEqual({ factor: 'news', measured: 0, missing: { 'not-read': 7 } });
    expect(coverage.map(({ factor }) => factor)).toEqual(FACTORS);
    for (const { measured, missing } of coverage) {
      expect(measured + Object.values(missing).reduce((total, count) => total + count, 0)).toBe(7);
    }
  });
});

describe('closingBars', () => {
  it('names the bar that closed each finished day, through a half-day, a holiday and the clocks', () => {
    expect(closingBars(NOW, 7)).toEqual(['2026-12-23T20:30:00.000Z', '2026-12-24T17:30:00.000Z', '2026-12-28T20:30:00.000Z', '2026-12-29T20:30:00.000Z', '2026-12-30T20:30:00.000Z']);
    expect(closingBars(new Date('2026-11-02T21:30:00Z'), 3)).toEqual(['2026-10-30T19:30:00.000Z', '2026-11-02T20:30:00.000Z']);
    // Before the close, today is not finished.
    expect(closingBars(new Date('2026-12-30T20:59:00Z'), 0)).toEqual([]);
  });
});

describe('readStoredFactors', () => {
  type Rows = Record<string, unknown[] | 'fails'>;
  /** Pages like the real one, and keeps what each table was asked. */
  const database = (tables: Rows) => {
    const asked: [string, string, ...unknown[]][] = [];
    const from = (table: string) => {
      const query: Record<string, unknown> = {};
      for (const name of ['select', 'eq', 'in', 'gte', 'lte', 'order']) query[name] = (...args: unknown[]) => { asked.push([table, name, ...args]); return query; };
      query.range = async (start: number, end: number) => {
        const rows = tables[table] ?? [];
        return rows === 'fails' ? { data: null, error: { message: 'down' } } : { data: rows.slice(start, end + 1), error: null };
      };
      return query;
    };
    return { from, asked };
  };
  const noSessions = async () => new Map<string, StoredSeries>();

  it('reads only the scanned companies, and nothing later than now', async () => {
    const db = database({ stock_tickers: [{ symbol: 'A' }, { symbol: 'B' }], ticker_news_map: Array.from({ length: 1500 }, () => ({ ticker: 'A', published_at: '2026-12-20T10:00:00Z', sentiment_score: 1 })) });
    const stored = await readStoredFactors(db, NOW, noSessions, db);
    expect(stored).toMatchObject({ symbols: ['A', 'B'], scores: [], closes: [], funds: [], sessions: null });
    expect(stored!.news).toHaveLength(1500);
    expect(db.asked).toContainEqual(['stock_tickers', 'eq', 'scan_enabled', true]);
    expect(db.asked).toContainEqual(['ticker_news_map', 'lte', 'published_at', NOW.toISOString()]);
    expect(db.asked).toContainEqual(['company_facts', 'lte', 'read_at', NOW.toISOString()]);
    expect(db.asked).toContainEqual(['reference_stocks', 'in', 'symbol', ['A', 'B']]);
    const bars = db.asked.filter(([table, step]) => table === 'stock_candles' && step === 'in').flatMap((call) => call[3] as string[]);
    expect(Math.min(...bars.map((at) => Date.parse(at)))).toBeGreaterThanOrEqual(NOW.getTime() - 180 * 86_400_000);
  });

  it('reads the daily scores with the server\'s own client, never the hourly ones and never with the reader\'s', async () => {
    const hourly = [{ symbol: 'A', candle_time: '2026-12-30T20:30:00Z', final_score: 85 }];
    const reader = database({ stock_tickers: [{ symbol: 'A' }], stock_signal_scores: hourly, radar_score_days: 'fails' });
    const server = database({ radar_score_days: [{ symbol: 'A', scored_day: '2026-12-30', score: 30 }] });
    // 9:50pm in New York on the 30th, already the 31st in Greenwich: the days asked for are New York's.
    const at = new Date('2026-12-31T02:50:00Z');
    const stored = (await readStoredFactors(reader, at, noSessions, server))!;
    expect(stored.scores).toEqual([{ symbol: 'A', scored_day: '2026-12-30', score: 30 }]);
    expect(companyFactors(stored, at)[0]!.readings[0]).toMatchObject({ figures: { score: 30 }, asOf: '2026-12-30' });
    expect(server.asked).toContainEqual(['radar_score_days', 'lte', 'day', '2026-12-30']);
    expect(server.asked).toContainEqual(['radar_score_days', 'gte', 'day', '2026-12-16']);
    expect(new Set(server.asked.map(([table]) => table))).toEqual(new Set(['radar_score_days']));
    expect(reader.asked.filter(([table]) => table === 'radar_score_days' || table === 'stock_signal_scores')).toEqual([]);
  });

  it('says the scores were not read when the server has no client of its own, and keeps the rest', async () => {
    const db = database({ stock_tickers: [{ symbol: 'A' }], radar_score_days: [{ symbol: 'A', scored_day: '2026-12-30', score: 30 }] });
    expect(await readStoredFactors(db, NOW, noSessions, null)).toMatchObject({ symbols: ['A'], scores: null, closes: [], news: [] });
  });

  it('leaves out a company from the New York day it left the market', async () => {
    // Qorvo left on 5 Oct 2026. Both instants are 5 Oct in UTC; the first is still 4 Oct in New York.
    const symbolsAt = async (at: string) => (await readStoredFactors(database({ stock_tickers: [{ symbol: 'A' }, { symbol: 'QRVO' }] }), new Date(at), noSessions))!.symbols;
    expect(await symbolsAt('2026-10-05T00:55:00Z')).toEqual(['A', 'QRVO']);
    expect(await symbolsAt('2026-10-05T22:30:00Z')).toEqual(['A']);
  });

  it('keeps a failed part apart from the rest, and gives up only without the list', async () => {
    const db = database({ stock_tickers: [{ symbol: 'A' }], stock_candles: 'fails' });
    const stored = await readStoredFactors(db, NOW, noSessions, db);
    expect(stored).toMatchObject({ closes: null, scores: [] });
    expect(await readStoredFactors(database({ stock_tickers: 'fails' }), NOW, noSessions)).toBeNull();
  });
});
