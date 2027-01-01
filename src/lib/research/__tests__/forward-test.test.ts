import { describe, expect, it } from 'vitest';
import { tradingDayAfter } from '@/lib/trading/pretend-trades';
import { assessmentsFor, evenlyWeighted, type Assessment, type FactorDayRow } from '../assessment-rows';
import { predictionSnapshot } from '../prediction-snapshot';
import { forwardTest, type Prices } from '../forward-test';

/** Thirty companies, so the top fifth is the first six: C00 to C05. By price alone it is the last six. */
const NAMES = Array.from({ length: 30 }, (_, i) => `C${String(i).padStart(2, '0')}`);
const TOP = NAMES.slice(0, 6);
const FIRST_DAY = '2026-01-05';
const FAR = '2099-12-31';
const after = (day: string, sessions: number) => tradingDayAfter(day, sessions, 'US')!;
const START = after(FIRST_DAY, 1);
const END = after(START, 20);

/** Saved at 5:30pm in New York, 9:30am the next morning in Sydney. */
const row = (assessedOn: string, symbol: string, over: Partial<Assessment> = {}): Assessment => ({
  assessedOn,
  symbol,
  score: 90 - NAMES.indexOf(symbol),
  priceScore: 50 + NAMES.indexOf(symbol),
  coverage: 80,
  financialsRead: true,
  recordedAt: `${assessedOn}T22:30:00Z`,
  version: 'v1',
  ...over,
});

/**
 * Recovery periods laid end to end. In each, the top six move by `top`, the rest by nothing and the fund by `fund`.
 * The next assessment is on the day the last period ended.
 */
function endToEnd(moves: Array<{ top: number; fund?: number }>) {
  const closes = new Map<string, number>();
  const finals = new Map<string, { worth: number; on: string }>();
  const rows: Assessment[] = [];
  const days: string[] = [];
  let day = FIRST_DAY;
  for (const { top, fund = 0 } of moves) {
    const start = after(day, 1);
    const end = after(start, 20);
    days.push(day);
    for (const symbol of [...NAMES, 'QQQ']) {
      const moved = symbol === 'QQQ' ? fund : TOP.includes(symbol) ? top : 0;
      closes.set(`${symbol} ${start}`, 100);
      closes.set(`${symbol} ${end}`, 100 + moved);
    }
    rows.push(...NAMES.map((symbol) => row(day, symbol)));
    day = end;
  }
  const prices: Prices = { closeOn: (symbol, on) => closes.get(`${symbol} ${on}`) ?? null, finalValue: (symbol) => finals.get(symbol) ?? null, readTo: FAR };
  return { rows, days, closes, finals, prices };
}
const run = (made: ReturnType<typeof endToEnd>, rows = made.rows, readTo = FAR) => forwardTest(rows, 'recovery', 'v1', { ...made.prices, readTo });
const flat: Prices = { closeOn: () => 100, finalValue: () => null, readTo: FAR };
/** Six good periods, the fund up in three and down in three. */
const STEADY = [5, 5.5, 6, 5, 5.5, 6].map((top, i) => ({ top, fund: i % 2 === 0 ? 1 : -1 }));

describe('one period, worked by hand', () => {
  it('takes the top fifth against every company, the fund and price alone', () => {
    const [day] = run(endToEnd([{ top: 10, fund: 4 }])).tested.days;
    // Six of thirty moved 10%, so the average company moved 2%. Costs are 0.3 points.
    expect(day).toMatchObject({ day: FIRST_DAY, endsOn: END, companies: 30, topFifth: 6, endedEarly: [], noStart: [] });
    expect(day.topPct).toBeCloseTo(10);
    expect(day.averagePct).toBeCloseTo(2);
    expect(day.overAverage).toBeCloseTo(7.7);
    expect(day.overFund).toBeCloseTo(5.7);
    expect(day.overPriceOnly).toBeCloseTo(10);
  });

  it('starts at the close after the assessment day, so that day’s own move is never counted', () => {
    const made = endToEnd([{ top: 10 }]);
    for (const symbol of TOP) made.closes.set(`${symbol} ${FIRST_DAY}`, 1);
    expect(run(made).tested.days[0].topPct).toBeCloseTo(10);
  });

  it('puts every company level with the last of the top fifth in it', () => {
    const made = endToEnd([{ top: 10 }]);
    const level = made.rows.map((item, i) => (i >= 5 && i < 10 ? { ...item, score: 85 } : item));
    const [day] = run(made, level).tested.days;
    expect(day.topFifth).toBe(10);
    expect(day.topPct).toBeCloseTo(6);
  });

  it('starts an Australian company at the first session there to open after the row was written', () => {
    for (const [time, start] of [['22:30', '2026-01-06'], ['23:30', '2026-01-07']]) {
      const made = endToEnd([{ top: 10, fund: 4 }]);
      const end = tradingDayAfter(start, 20, 'ASX')!;
      const rows = made.rows.map((item) => ({ ...item, symbol: item.symbol === 'C00' ? 'C00.AX' : item.symbol, recordedAt: `${FIRST_DAY}T${time}:00Z` }));
      made.closes.set(`C00.AX ${start}`, 50).set(`C00.AX ${end}`, 55);
      made.closes.set(`STW.AX ${start}`, 70).set(`STW.AX ${end}`, 63);
      const [day] = run(made, rows).tested.days;
      expect(day.topPct).toBeCloseTo(10);
      // Five against a fund up 4%, one against a fund down 10%.
      expect(day.fundPct).toBeCloseTo((5 * 4 - 10) / 6);
    }
  });
});

describe('the verdict', () => {
  it('is too early until six separate periods are over', () => {
    const { tested } = run(endToEnd(STEADY.slice(0, 5)));
    expect(tested).toMatchObject({ verdict: 'too early', readAt: null, overAverage: null, worstPct: null });
    expect(tested.separate).toHaveLength(5);
  });

  it('is ahead only when the gap clears the line against both', () => {
    const { tested } = run(endToEnd(STEADY));
    expect(tested).toMatchObject({ verdict: 'ahead', readAt: 6, fundRose: { periods: 3 }, fundFell: { periods: 3 } });
    // The gaps are 3.7, 4.1, 4.5, 3.7, 4.1, 4.5: mean 4.1, and 4.03 standard errors is 0.59.
    expect(tested.overAverage?.meanPct).toBeCloseTo(4.1);
    expect(tested.overAverage?.marginPct).toBeCloseTo(0.589, 2);
    expect(tested.overAverage?.showablePct).toBeCloseTo(0.711, 2);
  });

  it('could be luck when the periods scatter', () => {
    const { tested } = run(endToEnd([20, -10, 15, -8, 12, 1].map((top, i) => ({ top, fund: i < 3 ? 1 : -1 }))));
    expect(tested.verdict).toBe('ahead, could be luck');
    expect(tested.worstPct).toBeCloseTo(-8.3);
  });

  it('could be luck when the fund only ever rose, or the gap was only there when it did', () => {
    expect(run(endToEnd(STEADY.map(({ top }) => ({ top, fund: 1 })))).tested.verdict).toBe('ahead, could be luck');
    const oneFall = run(endToEnd(STEADY.map(({ top }, i) => ({ top, fund: i === 0 ? -1 : 1 })))).tested;
    expect(oneFall.overAverage?.clear).toBe(true);
    expect(oneFall.verdict).toBe('ahead, could be luck');
  });

  it('is behind when either yardstick did better', () => {
    expect(run(endToEnd(STEADY.map(() => ({ top: -2, fund: -9 })))).tested.verdict).toBe('behind');
    const behindFund = run(endToEnd(STEADY.map(({ top }) => ({ top, fund: 10 })))).tested;
    expect(behindFund.overAverage?.meanPct).toBeGreaterThan(0);
    expect(behindFund.verdict).toBe('behind');
  });

  it('keeps the reading at six until twelve are over', () => {
    const { tested } = run(endToEnd([...STEADY, { top: -60 }]));
    expect(tested.separate).toHaveLength(7);
    expect(tested).toMatchObject({ verdict: 'ahead', readAt: 6 });
  });

  it('counts every day but takes only periods that do not overlap as evidence', () => {
    const days = Array.from({ length: 60 }, (_, i) => (i === 0 ? FIRST_DAY : after(FIRST_DAY, i)));
    const { tested } = forwardTest(days.flatMap((day) => NAMES.map((symbol) => row(day, symbol))), 'recovery', 'v1', flat);
    expect(tested.days).toHaveLength(60);
    expect(tested.separate.map((day) => day.day)).toEqual([days[0], days[21], days[42]]);
    expect(tested.verdict).toBe('too early');
  });
});

describe('only what was known on the day', () => {
  it('a ranking written afterwards with the answers in it changes nothing', () => {
    const made = endToEnd(STEADY.map(() => ({ top: -5 })));
    const honest = run(made);
    // The leak: the same days scored again once the losers were known, the six that fell put last.
    const leaked = made.rows.map((item) => ({ ...item, score: 100 - item.score, recordedAt: '2026-12-01T22:30:00Z' }));
    const both = run(made, [...leaked, ...made.rows]);
    expect(both.tested).toEqual(honest.tested);
    expect(both.leftOut.corrections).toBe(180);

    const alone = run(made, leaked);
    expect(alone.leftOut.writtenLate).toBe(180);
    expect(alone.tested.days).toEqual([]);
  });

  it('draws the line at the next open in New York', () => {
    const made = endToEnd([{ top: 10 }]);
    const late = (recordedAt: string) => run(made, made.rows.map((item) => ({ ...item, recordedAt }))).leftOut.writtenLate;
    expect(late('2026-01-06T14:29:00Z')).toBe(0);
    expect(late('2026-01-06T14:30:00Z')).toBe(30);
    expect(late('2026-01-04T22:30:00Z')).toBe(30);
  });
});

describe('companies that left are counted, never dropped quietly', () => {
  it('values one that failed at its last close, or at its final value when that is known', () => {
    const made = endToEnd([{ top: 10 }]);
    made.closes.delete(`C03 ${END}`);
    made.closes.set(`C03 ${after(START, 7)}`, 40);
    const [lastClose] = run(made).tested.days;
    expect(lastClose.endedEarly).toEqual(['C03']);
    expect(lastClose.topPct).toBeCloseTo((5 * 10 - 60) / 6);

    made.finals.set('C03', { worth: 5, on: after(START, 8) });
    expect(run(made).tested.days[0].topPct).toBeCloseTo((5 * 10 - 95) / 6);
  });

  it('never reads the new owner of a ticker as the old company', () => {
    // Qorvo was bought on 5 October 2026. A close on that ticker afterwards is somebody else's.
    const day = '2026-09-15';
    const rows = NAMES.map((symbol) => (symbol === 'C03' ? { ...row(day, symbol), symbol: 'QRVO' } : row(day, symbol)));
    const closeOn = (symbol: string, on: string) => (symbol !== 'QRVO' ? 100 : on >= '2026-10-05' ? 7 : on === '2026-10-02' ? 120 : 100);
    const [counted] = forwardTest(rows, 'recovery', 'v1', { ...flat, closeOn }).tested.days;
    expect(counted.endedEarly).toEqual(['QRVO']);
    expect(counted.topPct).toBeCloseTo(20 / 6);
  });

  it('never uses a final value from after the period', () => {
    const made = endToEnd([{ top: 10 }]);
    made.closes.delete(`C03 ${END}`);
    made.closes.set(`C03 ${after(START, 7)}`, 40);
    made.finals.set('C03', { worth: 900, on: after(END, 1) });
    expect(run(made).tested.days[0].topPct).toBeCloseTo((5 * 10 - 60) / 6);
  });

  it('counts a day with three known endings, and drops it when the same three have no known reason', () => {
    const made = endToEnd([{ top: 10 }]);
    const gone = ['C03', 'C20', 'C21'];
    for (const symbol of gone) made.closes.delete(`${symbol} ${END}`);
    expect(run(made).tested).toMatchObject({ days: [], notCounted: { missingPrices: 1 } });

    // An ending after the period explains nothing inside it.
    for (const symbol of gone) made.finals.set(symbol, { worth: 50, on: after(END, 1) });
    expect(run(made).tested.notCounted.missingPrices).toBe(1);

    for (const symbol of gone) made.finals.set(symbol, { worth: 50, on: after(START, 8) });
    const [day] = run(made).tested.days;
    expect(day.endedEarly).toEqual(gone);
    expect(day.topPct).toBeCloseTo((5 * 10 - 50) / 6);
    expect(day.averagePct).toBeCloseTo((5 * 10 - 3 * 50) / 30);
  });

  it('does not hold a listed ending against the day, inside the period or on its first session', () => {
    // One close with no known reason is within the limit of 1.5 in 30. Qorvo beside it would be over.
    for (const [day, ending] of [['2026-09-15', 'endedEarly'], ['2026-10-02', 'noStart']] as const) {
      const rows = NAMES.map((symbol) => (symbol === 'C03' ? { ...row(day, symbol), symbol: 'QRVO' } : row(day, symbol)));
      const end = after(day, 21);
      const closeOn = (symbol: string, on: string) => (symbol === 'C20' && on === end ? null : 100);
      const [counted] = forwardTest(rows, 'recovery', 'v1', { ...flat, closeOn }).tested.days;
      expect(counted[ending]).toContain('QRVO');
    }
  });

  it('follows a company that only changed its ticker', () => {
    // Pure Storage has traded as P, not PSTG, since 17 April 2026.
    const day = '2026-04-06';
    const rows = NAMES.map((symbol) => (symbol === 'C03' ? { ...row(day, symbol), symbol: 'PSTG' } : row(day, symbol)));
    const closeOn = (symbol: string, on: string) => (symbol === 'P' ? 130 : symbol === 'PSTG' && on >= '2026-04-17' ? 7 : 100);
    const [counted] = forwardTest(rows, 'recovery', 'v1', { ...flat, closeOn }).tested.days;
    expect(counted.endedEarly).toEqual([]);
    expect(counted.topPct).toBeCloseTo(30 / 6);
  });

  it('names one nobody could have bought, and leaves it out of the average', () => {
    const made = endToEnd([{ top: 10 }]);
    made.closes.delete(`C20 ${START}`);
    const [day] = run(made).tested.days;
    expect(day.noStart).toEqual(['C20']);
    expect(day.averagePct).toBeCloseTo(60 / 29);
  });

  it('does not count a day when so many closes are missing that the prices are at fault', () => {
    const made = endToEnd([{ top: 10 }]);
    made.closes.delete(`C20 ${END}`);
    made.closes.delete(`C21 ${END}`);
    expect(run(made).tested).toMatchObject({ days: [], notCounted: { missingPrices: 1 } });
  });

  it('waits for a period that is not over, and says when the fund has no price', () => {
    const made = endToEnd([{ top: 10 }]);
    expect(run(made, made.rows, after(START, 19)).tested.notCounted.waiting).toBe(1);
    expect(run(made, made.rows, END).tested.days).toHaveLength(1);
    made.closes.delete(`QQQ ${END}`);
    expect(run(made).tested.notCounted.noFundPrice).toBe(1);
  });

  it('leaves out a row it cannot read', () => {
    const made = endToEnd([{ top: 10 }]);
    const bad = [row('2026-01-04', 'C00'), row(FIRST_DAY, 'BAD', { score: Number.NaN }), row(FIRST_DAY, 'BAD', { score: 99, recordedAt: 'soon' })];
    const result = run(made, [...made.rows, ...bad]);
    expect(result.leftOut.unreadable).toBe(3);
    expect(result.tested.days[0].companies).toBe(30);
  });
});

describe('companies with too little evidence', () => {
  it('are tested on their own', () => {
    const made = endToEnd([{ top: 10 }]);
    const result = run(made, made.rows.map((item, i) => ({ ...item, coverage: i < 5 ? 59 : 60 })));
    expect(result.tested.days[0].companies).toBe(25);
    expect(result.thinEvidence).toMatchObject({ days: [], notCounted: { tooFewCompanies: 1 } });
  });

  it('include any without financials on the two longer horizons', () => {
    const rows = NAMES.map((symbol) => row(FIRST_DAY, symbol, { financialsRead: false }));
    expect(forwardTest(rows, 'recovery', 'v1', flat).tested.days).toHaveLength(1);
    const sixMonth = forwardTest(rows, 'six-month', 'v1', flat);
    expect(sixMonth.tested.days).toEqual([]);
    expect(sixMonth.thinEvidence.days).toHaveLength(1);
  });
});

it('starts again when the ranking changes, and again when an old version comes back', () => {
  const made = endToEnd(STEADY);
  const versions = ['v1', 'v1', 'v2', 'v2', 'v1', 'v1'];
  const rows = made.rows.map((item) => ({ ...item, version: versions[made.days.indexOf(item.assessedOn)] }));
  const result = run(made, rows);
  expect(result).toMatchObject({ version: 'v1', from: made.days[4], leftOut: { otherVersion: 120 } });
  expect(result.tested.days.map((day) => day.day)).toEqual(made.days.slice(4));
  expect(forwardTest(rows, 'recovery', 'v3', made.prices)).toMatchObject({ from: null, leftOut: { otherVersion: 180 } });
});

it('has nothing to say with no rows', () => {
  expect(forwardTest([], 'three-year', 'v1', flat)).toMatchObject({ from: null, tested: { verdict: 'too early', days: [] } });
});

describe('the saved rows', () => {
  // Technical, financial, funds, insiders, awards, chain, theme, news, downside.
  const saved = (symbol: string, factor_values: Array<number | null>, over: Partial<FactorDayRow> = {}): FactorDayRow => ({
    day: FIRST_DAY,
    symbol,
    revision: 0,
    factor_values,
    rules_version: 'factors-1 weights-1',
    saved_at: '2026-01-05T22:30:08.123456+00:00',
    ...over,
    figures: { __predictions: predictionSnapshot(symbol, over.factor_values ?? factor_values) },
  });
  const AAA = [0.5, null, null, null, null, null, 0, -1, 1];

  it('are scored for one horizon, with a middling factor counted and an unread one not', () => {
    // Of 100: technical 55 at a half, downside 20 for it and news 10 against it. Theme was read, in the middle.
    expect(assessmentsFor([saved('AAA', AAA), saved('BBB', [null, null, 1, null, null, null, null, null, null])], 'recovery')).toEqual({
      assessments: [
        { assessedOn: FIRST_DAY, symbol: 'AAA', score: 68.75, priceScore: 73.75, coverage: 95, financialsRead: false, recordedAt: '2026-01-05T22:30:08.123456+00:00', version: 'factors-1 weights-1' },
      ],
      // Funds weigh nothing for a recovery, so BBB has no evidence for one.
      noEvidence: 1,
      corrections: { used: 0, leftOut: 0 },
    });
  });

  it('say when financials were read, and when price was not', () => {
    const [only] = assessmentsFor([saved('AAA', [null, 0, null, null, null, null, null, null, null])], 'six-month').assessments;
    expect(only).toMatchObject({ score: 50, coverage: 20, financialsRead: true, priceScore: null });
  });

  const ONES = [1, 1, 1, 1, 1, 1, 1, 1, 1];
  const correctedAt = (saved_at: string, over: Partial<FactorDayRow> = {}) => saved('AAA', ONES, { revision: 1, saved_at, ...over });
  const scoresOf = (...corrections: FactorDayRow[]) => {
    const answer = assessmentsFor([...corrections, saved('AAA', AAA)], 'recovery');
    return { scores: answer.assessments.map((item) => item.score), ...answer.corrections };
  };

  it('use the newest correction saved before the next New York open, wherever it is in the list', () => {
    expect(scoresOf(correctedAt('2026-01-05T23:00:00+00:00'))).toEqual({ scores: [100], used: 1, leftOut: 0 });
    // 9:29 the next morning in New York: the market has not opened, so no price the test buys at is known.
    const second = correctedAt('2026-01-06T14:29:00+00:00', { revision: 2, factor_values: ONES.map(() => 0) });
    expect(scoresOf(second, correctedAt('2026-01-05T23:00:00+00:00'))).toEqual({ scores: [50], used: 2, leftOut: 0 });
  });

  it('never use one saved once that market had opened, and keep the one before it', () => {
    expect(scoresOf(correctedAt('2026-01-06T14:30:00+00:00'))).toEqual({ scores: [68.75], used: 0, leftOut: 1 });
    const late = correctedAt('2026-03-01T12:00:00+00:00', { revision: 2, factor_values: ONES.map(() => -1) });
    expect(scoresOf(late, correctedAt('2026-01-05T23:00:00+00:00'))).toEqual({ scores: [100], used: 1, leftOut: 1 });
  });

  it('never use one made under other rules, one with no day, or one with no first row behind it', () => {
    expect(scoresOf(correctedAt('2026-01-05T23:00:00+00:00', { rules_version: 'factors-2 weights-1' }))).toEqual({ scores: [68.75], used: 0, leftOut: 1 });
    expect(scoresOf(correctedAt('not a time'))).toEqual({ scores: [68.75], used: 0, leftOut: 1 });
    expect(assessmentsFor([correctedAt('2026-01-05T23:00:00+00:00')], 'recovery')).toEqual({ assessments: [], noEvidence: 0, corrections: { used: 0, leftOut: 1 } });
  });

  it('give the challenger the same corrected row as the ranking', () => {
    const rows = [correctedAt('2026-01-05T23:00:00+00:00'), saved('AAA', AAA)];
    expect(evenlyWeighted(rows, 'recovery').map((item) => [item.score, item.recordedAt])).toEqual([[100, '2026-01-05T23:00:00+00:00']]);
  });

  it('cannot be improved by a correction that knows the answer', () => {
    const made = endToEnd([{ top: -5 }]);
    const rows = NAMES.map((symbol, i) => saved(symbol, [1 - i / 20, null, null, null, null, null, null, null, 0]));
    const answers = rows.map((item) => {
      const factor_values = item.factor_values.map((value) => value && -value);
      return { ...item, revision: 1, factor_values, figures: { __predictions: predictionSnapshot(item.symbol, factor_values) }, saved_at: `${END}T22:30:00Z` };
    });
    const test = (list: FactorDayRow[]) => forwardTest(assessmentsFor(list, 'recovery').assessments, 'recovery', 'factors-1 weights-1', made.prices).tested;
    expect(test([...answers, ...rows])).toEqual(test(rows));
  });

  it('go through the forward test under their rules version', () => {
    const made = endToEnd([{ top: 10, fund: 4 }]);
    const rows = NAMES.map((symbol, i) => saved(symbol, [1 - i / 20, null, null, null, null, null, null, null, 0]));
    const { tested, leftOut } = forwardTest(assessmentsFor(rows, 'recovery').assessments, 'recovery', 'factors-1 weights-1', made.prices);
    expect(tested.days[0]).toMatchObject({ companies: 30, topFifth: 6 });
    expect(tested.days[0].overAverage).toBeCloseTo(7.7);
    expect(leftOut).toEqual({ writtenLate: 0, corrections: 0, otherVersion: 0, unreadable: 0 });
  });
});
