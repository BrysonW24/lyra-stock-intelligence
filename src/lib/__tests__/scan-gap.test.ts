/** A score is compared with the one before it, and that one can be from before a missed trading day, or worked out by other rules. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { hasComparableScore } from '@/components/radar/comparable-score';
import { rowReadLine } from '@/components/HoldingsMomentumBoard';
import { scoreChangeWords } from '@/components/charts/ChartsView';
import { ScanDeltaPanel, sinceRead } from '@/components/tickers/ScanDeltaPanel';
import { latestSignals, type SignalRecord } from '@/lib/data';
import { whyNotSplit } from '@/lib/score-change';
import { changeFields, comparedDelta, comparedText } from '@/lib/score-comparison';
import { setupChanges } from '@/lib/setup-changes';

const PARTS = { rsi: 10, macd: 10, price_location: 10, trend: 10, volume: 10 };

/** The row the app reads for a scan at `at`, compared by the scanner with the scan at `before`. */
function scanned(before: string | null, at: string, symbol = 'NVDA', parts: typeof PARTS | null = PARTS, rules = 'momentum_recovery_v1') {
  const record: SignalRecord = {
    symbol, timeframe: '1h', candle_time: at, signal_score: 75, signal_type: 'momentum_recovery_v1', signal_status: 'strong_setup',
    previous_signal_score: 58, signal_score_delta: 17, action_state: 'watch', lifecycle_state: 'upgraded', explanation: null,
    raw_payload: before ? { compared_with: { at: before, rules, parts } } : {},
  };
  return latestSignals([record], [])[0]!;
}

// 10 December 2026 is a Thursday.
const THURSDAY = '2026-12-10T20:30:00+00:00';
const FRIDAY = '2026-12-11T14:30:00+00:00';
const FRIDAY_LATER = '2026-12-11T15:30:00+00:00';
const MONDAY = '2026-12-14T14:30:00+00:00';

describe('a change between two hourly scans', () => {
  it.each([
    ['one hour apart', FRIDAY, FRIDAY_LATER],
    ['from one trading day to the next', THURSDAY, FRIDAY],
    ['over a weekend', FRIDAY, MONDAY],
  ])('is shown when the scans are %s', (_, before, at) => {
    const row = scanned(before, at);
    expect(comparedText(row)).toBe('+17');
    expect(hasComparableScore(row, false)).toBe(true);
    expect(sinceRead(row, false)).toBe('since the last scan');
  });

  it('is left out when a trading day was missed between them', () => {
    const row = scanned(THURSDAY, MONDAY);
    expect(comparedDelta(row)).toBeNull();
    expect(comparedText(row)).toBe('not compared');
    expect(hasComparableScore(row, false)).toBe(false);
    expect(setupChanges([row], 70)).toEqual([]);
  });

  it('says a trading day was missed where the line names what it is compared with', () => {
    expect(sinceRead(scanned(THURSDAY, MONDAY), false)).toBe('since the last scan, before a missed trading day');
  });

  it("goes by the exchange's own days, so an ASX morning in the evening of the day before in GMT is not a missed day", () => {
    // Thursday 3pm and Friday 10am in Sydney.
    expect(comparedText(scanned('2026-12-10T04:00:00+00:00', '2026-12-10T23:00:00+00:00', 'CBA.AX'))).toBe('+17');
    expect(comparedText(scanned('2026-12-09T04:00:00+00:00', '2026-12-10T23:00:00+00:00', 'CBA.AX'))).toBe('not compared');
  });

  it('goes by the time alone when the earlier scan is too old to have its five parts', () => {
    const gap = scanned(THURSDAY, MONDAY, 'NVDA', null);
    expect(comparedText(gap)).toBe('not compared');
    expect(whyNotSplit(gap)).toContain('not from trading days in a row');
    const next = scanned(THURSDAY, FRIDAY, 'NVDA', null);
    expect(comparedText(next)).toBe('+17');
    expect(whyNotSplit(next)).toContain('were not kept');
  });

  it('stays on a row stored before the scanner kept the earlier scan, since nothing says a day was missed', () => {
    expect(comparedText(scanned(null, MONDAY))).toBe('+17');
  });

  it('does not touch a row scored again on daily prices, which has its own check', () => {
    expect(comparedText({ ...scanned(THURSDAY, MONDAY), scoredOn: 'daily', dailyComparison: undefined })).toBe('+17');
  });
});

describe('a change between two sets of scoring rules', () => {
  const changed = () => scanned(FRIDAY, FRIDAY_LATER, 'NVDA', PARTS, 'older_rules');
  const daily = (before: string) => ({
    ...scanned(FRIDAY, FRIDAY_LATER), scoredOn: 'daily' as const, scoredDay: '2026-12-11',
    dailyComparison: { symbol: 'NVDA', from: '2026-12-10', to: '2026-12-11', rules: { before, after: 'momentum_recovery_v1' },
      before: { rsiScore: 10, macdScore: 10, priceLocationScore: 10, trendScore: 10, volumeScore: 10 } },
  });

  it('is left out on the same day, from two scans or from daily prices', () => {
    for (const row of [changed(), daily('older_rules')]) {
      expect(comparedDelta(row)).toBeNull();
      expect(comparedText(row)).toBe('not compared');
      expect(hasComparableScore(row, false)).toBe(false);
      expect(changeFields(row)).toEqual({ scoreDelta: null, changeLeftOut: true });
      expect(setupChanges([row], 70)).toEqual([]);
      expect(whyNotSplit(row)).toContain('scoring rules changed');
    }
    expect(comparedText(daily('momentum_recovery_v1'))).toBe('+17');
    expect(hasComparableScore(daily('momentum_recovery_v1'), false)).toBe(true);
  });

  it('is left out when the earlier scan kept its rules and not its parts', () => {
    expect(comparedText(scanned(FRIDAY, FRIDAY_LATER, 'NVDA', null, 'older_rules'))).toBe('not compared');
  });

  it('is put down to the rules, not to a missing trading day', () => {
    expect(scoreChangeWords(changed(), false)).toBe('scored by new rules, so not compared');
    expect(rowReadLine(changed(), false)).toBe('Not compared - the scoring rules changed since the score before.');
  });

  it('prints no earlier score beside the new one', () => {
    const panel = (row: ReturnType<typeof changed>) => renderToStaticMarkup(createElement(ScanDeltaPanel, { signal: row }));
    expect(panel(scanned(FRIDAY, FRIDAY_LATER))).toContain('58');
    expect(panel(changed())).not.toContain('58');
    expect(panel(changed())).toContain('not compared');
  });
});
