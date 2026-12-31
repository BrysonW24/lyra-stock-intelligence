/** A score from the hourly scan is compared with the scan before it, and that scan can be from before a missed trading day. */
import { describe, expect, it } from 'vitest';
import { hasComparableScore } from '@/components/radar/comparable-score';
import { sinceRead } from '@/components/tickers/ScanDeltaPanel';
import { latestSignals, type SignalRecord } from '@/lib/data';
import { whyNotSplit } from '@/lib/score-change';
import { comparedDelta, comparedText } from '@/lib/score-comparison';
import { setupChanges } from '@/lib/setup-changes';

const PARTS = { rsi: 10, macd: 10, price_location: 10, trend: 10, volume: 10 };

/** The row the app reads for a scan at `at`, compared by the scanner with the scan at `before`. */
function scanned(before: string | null, at: string, symbol = 'NVDA', parts: typeof PARTS | null = PARTS) {
  const record: SignalRecord = {
    symbol, timeframe: '1h', candle_time: at, signal_score: 75, signal_type: 'momentum_recovery_v1', signal_status: 'strong_setup',
    previous_signal_score: 58, signal_score_delta: 17, action_state: 'watch', lifecycle_state: 'upgraded', explanation: null,
    raw_payload: before ? { compared_with: { at: before, rules: 'momentum_recovery_v1', parts } } : {},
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
