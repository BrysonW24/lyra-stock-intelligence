/** The reason for a pretend buy: what can be sent, what the prices say of it, and how finished trades are counted. */
import { describe, expect, it } from 'vitest';
import type { PriceLine } from '../did-it-pay-prices';
import {
  NO_ANSWERS, ReasonInput, answersIn, cannotShow, checkWrongIf, finishOf, nextCheck, practiceReview, practiceSoFar, practisedBefore, reasonGiven, reviewIsLate, wrongIfWords,
  type KeptReason, type TradeNotes,
} from '../paper-reasons';
import type { Move, PretendTrade } from '../pretend-trades';

const step = (days: 5 | 20 | 60, dueOn: string, move: Move | null) => ({ days, dueOn, late: false, move, state: move ? ('in' as const) : ('due' as const) });
const trade = (over: Partial<PretendTrade> = {}): PretendTrade => ({
  id: 'a', symbol: 'TXN', reason: null, lyraReasons: { tags: ['Volume 2.1x usual'], day: '2026-09-28' }, currency: 'USD', boughtOn: '2026-09-28', countedFrom: '2026-09-28', daysIn: 60,
  boughtPrice: 190, indexSymbol: 'QQQ',
  steps: [step(5, '2026-10-05', { pct: 1, indexPct: 0.5 }), step(20, '2026-10-26', { pct: 4, indexPct: 2 }), step(60, '2026-12-22', { pct: 9.6, indexPct: 6.3 })],
  latest: { days: 60, pct: 9.6, indexPct: 6.3 }, stop: { price: 175, reachedOn: null, checkedTo: null }, target: null, sold: null, atSale: null, ...over,
});
const reason = (over: Partial<KeptReason> = {}): KeptReason => ({ why: null, wrongIf: null, wrongWords: null, lookAgainDays: null, writtenAt: '2026-09-28T15:00:00Z', ...over });
/** Daily closes from the Monday of the buy to the Monday after, the price paid first. */
const share = (prices: Array<[on: string, price: number]>, paid = 190): { share: PriceLine } => ({
  share: { state: 'ready', symbol: 'TXN', source: 'Yahoo Finance', from: { on: '2026-09-28', price: paid }, points: prices.map(([on, price]) => ({ on, price, pct: (price / paid - 1) * 100 })) } as unknown as PriceLine,
});
const WEEK: Array<[string, number]> = [['2026-09-28', 190], ['2026-09-29', 185], ['2026-09-30', 181.4], ['2026-10-01', 184], ['2026-10-02', 188], ['2026-10-05', 191]];

describe('what the three questions come to', () => {
  it('sends nothing when every question was skipped', () => {
    expect(reasonGiven(NO_ANSWERS, true)).toBeNull();
    expect(reasonGiven({ ...NO_ANSWERS, why: '   ', wrongIf: 'own' }, true)).toBeNull();
  });

  it('drops the stop as an answer once no stop is typed, and keeps the rest', () => {
    const draft = { ...NO_ANSWERS, why: ' Busy ', wrongIf: 'stop' as const };
    expect(reasonGiven(draft, true)).toEqual({ why: 'Busy', wrongIf: 'stop' });
    expect(reasonGiven(draft, false)).toEqual({ why: 'Busy' });
  });

  it('sends their own words only with that choice, and counts it once', () => {
    const given = reasonGiven({ why: '', wrongIf: 'own', wrongWords: 'Sales fall', lookAgainDays: 60 }, false);
    expect(given).toEqual({ wrongIf: 'own', wrongWords: 'Sales fall', lookAgainDays: 60 });
    expect(answersIn(given)).toBe(2);
    expect(reasonGiven({ why: '', wrongIf: 'fund', wrongWords: 'Sales fall', lookAgainDays: null }, false)).toEqual({ wrongIf: 'fund' });
  });

  it('refuses what the table refuses', () => {
    for (const bad of [{}, { wrongIf: 'own' }, { wrongIf: 'fund', wrongWords: 'x' }, { lookAgainDays: 30 }, { why: 'a'.repeat(301) }, { why: 'x', symbol: 'TXN' }]) expect(ReasonInput.safeParse(bad).success).toBe(false);
    expect(ReasonInput.safeParse({ why: 'x' }).success).toBe(true);
  });

  it('says each choice in words', () => {
    expect(wrongIfWords({ wrongIf: 'stop' }, 'US$175.00')).toBe('It closes under US$175.00');
    expect(wrongIfWords({ wrongIf: 'fund' }, null)).toBe('It trails the index fund');
    expect(wrongIfWords({ wrongIf: 'own', wrongWords: 'Sales fall' }, null)).toBe('Sales fall');
  });
});

describe('when a trade is finished', () => {
  it('ends on the day the reader picked, or the last check when they picked none', () => {
    expect(finishOf(trade(), null)).toMatchObject({ on: '2026-12-22', sold: false });
    expect(finishOf(trade(), reason({ lookAgainDays: 5 }))).toMatchObject({ on: '2026-10-05', move: { pct: 1 } });
    const waiting = trade({ steps: [step(5, '2026-10-05', { pct: 1, indexPct: 0.5 }), step(20, '2026-10-26', null), step(60, '2026-12-22', null)] });
    expect(finishOf(waiting, null)).toBeNull();
    expect(finishOf(waiting, reason({ lookAgainDays: 20 }))).toBeNull();
  });

  it('ends at a sale whatever day was picked', () => {
    expect(finishOf(trade({ sold: { on: '2026-10-01', move: { pct: -3, indexPct: 1 } } }), reason({ lookAgainDays: 60 }))).toEqual({ on: '2026-10-01', move: { pct: -3, indexPct: 1 }, sold: true });
  });

  it('calls a review late only some days after it was due', () => {
    const finish = finishOf(trade(), null)!;
    expect(reviewIsLate(trade(), finish, new Date('2026-12-24T18:00:00Z'))).toBe(false);
    expect(reviewIsLate(trade(), finish, new Date('2026-12-31T18:00:00Z'))).toBe(true);
  });
});

describe('what would prove them wrong', () => {
  const byStop = reason({ wrongIf: 'stop', lookAgainDays: 5 });
  const check = (closes: Array<[string, number]>, over: Partial<PretendTrade> = {}, paid?: number) => {
    const held = trade(over);
    return checkWrongIf(held, byStop, finishOf(held, byStop)!, share(closes, paid));
  };

  it('names the lowest close when it never closed under the stop', () => {
    expect(check(WEEK)).toEqual({ found: 'never_under', on: '2026-09-30', lowest: 181.4 });
  });

  it('names the first close under it', () => {
    expect(check(WEEK.map(([on, price]) => [on, on === '2026-10-01' ? 174 : on === '2026-10-02' ? 170 : price]))).toEqual({ found: 'under', on: '2026-10-01', close: 174 });
  });

  it('never says never when a trading day is missing', () => {
    expect(check(WEEK.filter(([on]) => on !== '2026-10-01'))).toEqual({ found: 'not_known' });
    expect(checkWrongIf(trade(), byStop, finishOf(trade(), byStop)!, null)).toEqual({ found: 'not_known' });
  });

  it('reads a share split since as the same share, not as a fall', () => {
    expect(check(WEEK.map(([on, price]) => [on, price / 10]), {}, 19)).toMatchObject({ found: 'never_under', on: '2026-09-30' });
  });

  it('leaves out the close on the day of a sale, which came after it', () => {
    const sold = { on: '2026-10-01', move: { pct: -2, indexPct: 0 } };
    expect(check(WEEK.map(([on, price]) => [on, on === '2026-10-01' ? 100 : price]), { sold })).toMatchObject({ found: 'never_under' });
  });

  it('compares with the fund as printed, and leaves their own words alone', () => {
    const byFund = reason({ wrongIf: 'fund' });
    const at = (pct: number, indexPct: number | null) => checkWrongIf(trade(), byFund, { on: '2026-12-22', move: { pct, indexPct }, sold: false }, null);
    expect(at(1, 2)).toMatchObject({ found: 'trailed' });
    expect(at(2.01, 2.04)).toMatchObject({ found: 'did_not_trail' });
    expect(at(1, null)).toEqual({ found: 'not_known' });
    expect(checkWrongIf(trade(), reason({ wrongIf: 'own', wrongWords: 'Sales fall' }), finishOf(trade(), null)!, share(WEEK))).toEqual({ found: 'own_words' });
  });
});

describe('the review', () => {
  const ended = (id: string, pct: number, indexPct: number | null, tags: string[] | null) =>
    trade({ id, lyraReasons: tags && { tags, day: '2026-09-28' }, sold: { on: '2026-10-01', move: { pct, indexPct } } });
  const trades = [
    ended('a', -1, 1, ['Volume 2.1x usual', 'Near its 60-day low']), ended('b', 3, 1, ['Volume 3x usual on Mon 28 Sep']),
    ended('c', 1, null, []), ended('d', 2, 2, null), trade({ id: 'e', steps: [step(5, '2026-10-05', null)], latest: null }),
  ];
  const notes: TradeNotes = { reasons: {}, reviews: { a: { change: 'too_soon', note: 'Wait.', reviewedAt: '2026-10-02T00:00:00Z' }, b: { change: 'nothing', note: null, reviewedAt: '2026-10-02T00:00:00Z' } } };
  const review = practiceReview(trades, notes);

  it('counts each finished trade once in each list, and none that is still running', () => {
    expect(review.finished.map((each) => each.trade.id)).toEqual(['a', 'b', 'c', 'd']);
    for (const list of [review.byReason, review.byChange]) expect(list.flatMap((group) => group.trades.map((each) => each.trade.id)).sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('groups by the first reason without its figure, and never calls an unkept reason their own idea', () => {
    expect(review.byReason.map(({ name, ahead, trades: held }) => [name, ahead, held.length])).toEqual([['High volume', 1, 2], ['My own idea', 0, 1], ['No reason kept', 0, 1]]);
  });

  it('draws those ahead first, and a trade with no fund price as neither', () => {
    expect(review.byReason[0]!.trades.map((each) => each.side)).toEqual(['ahead', 'behind']);
    expect(review.byReason[1]!.trades[0]!.side).toBe('neither');
  });

  it('keeps a trade with no review apart from "Nothing"', () => {
    expect(review.byChange.map(({ name, trades: held }) => [name, held.length])).toEqual([['Nothing', 1], ['Bought too soon', 1], ['Not reviewed yet', 2]]);
  });

  it('says what a count cannot show at any number', () => {
    expect([cannotShow(1), cannotShow(9), cannotShow(14)]).toEqual(['One trade cannot show what works.', 'Nine trades cannot show what works.', '14 trades cannot show what works.']);
  });

  it('names the next day a trade is checked, and no day that has passed', () => {
    expect(nextCheck([trade({ latest: null, steps: [step(5, '2026-10-05', null)] })])).toEqual({ on: '2026-10-05', first: true });
    expect(nextCheck([trade({ latest: null, steps: [{ ...step(5, '2026-10-05', null), late: true }] })])).toBeNull();
    expect(nextCheck([])).toBeNull();
  });
});

describe('practice before a real buy', () => {
  it('finds the latest practice trade in the same stock from an earlier day, and none from the same day', () => {
    const held = [trade({ id: 'old', boughtOn: '2026-08-03' }), trade({ id: 'new' }), trade({ id: 'other', symbol: 'AMD' })];
    expect(practisedBefore(held, 'TXN', '2026-10-01')?.id).toBe('new');
    expect(practisedBefore(held, 'TXN', '2026-09-28')?.id).toBe('old');
    expect(practisedBefore(held, 'NVDA', '2026-10-01')).toBeNull();
  });

  it('leaves out a day that could still be the same one: Tuesday in Sydney is Monday in New York', () => {
    expect(practisedBefore([trade()], 'TXN', '2026-09-29')).toBeNull();
    expect(practisedBefore([trade()], 'TXN', '2026-09-30')?.id).toBe('a');
    expect(practisedBefore([trade({ symbol: 'BHP.AX' })], 'BHP.AX', '2026-09-29')?.id).toBe('a');
  });

  it('gives the sale, else the latest check, else nothing', () => {
    expect(practiceSoFar(trade())).toEqual({ on: '2026-12-22', move: { pct: 9.6, indexPct: 6.3 } });
    expect(practiceSoFar(trade({ sold: { on: '2026-10-01', move: null } }))).toBeNull();
    expect(practiceSoFar(trade({ steps: [step(5, '2026-10-05', null)] }))).toBeNull();
  });
});
