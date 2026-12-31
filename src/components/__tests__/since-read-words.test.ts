// @vitest-environment jsdom
/**
 * A sentence about how a score moved must name the two reads it compares. A row scored on daily
 * prices (Solo always, an account normally) compares the previous trading day with the latest; only
 * a row that kept the stored hourly scan compares two scans. The home board's line and the charts
 * page's factor cards take their words from the same rule as the ticker page's panel.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: () => {} }), usePathname: () => '/', useSearchParams: () => new URLSearchParams() }));

import { readLine, rowReadLine } from '@/components/HoldingsMomentumBoard';
import { scoreChangeWords } from '@/components/charts/ChartsView';
import { SAMPLE_READ_NOTE, readBasis, sinceRead } from '@/components/tickers/ScanDeltaPanel';
import { demoDashboardData } from '@/lib/demo-data';
import type { SignalRow } from '@/types/scanner';

const base = demoDashboardData.signals[0];
const row = (over: Partial<SignalRow>): SignalRow => ({
  ...base,
  scoredDay: '2026-12-11',
  dailyComparison: { symbol: over.symbol ?? base.symbol, from: '2026-12-10', to: '2026-12-11', before: base.scoreBreakdown },
  ...over,
});
const DAILY = 'since the previous trading day';
const SCAN = 'since the last scan';

describe('which two reads a change compares', () => {
  it('names the available close when the pair is missing or belongs to another session', () => {
    for (const solo of [true, false]) {
      for (const extra of [{ dailyComparison: null }, { scoredDay: '2026-12-14' }]) {
        expect(sinceRead(row({ scoredOn: 'daily', ...extra }), solo)).toBe('since the previous available close');
      }
    }
  });

  it('is the previous trading day for a row scored on daily prices', () => {
    expect(sinceRead(row({ scoredOn: 'daily' }), false)).toBe(DAILY);
  });

  it('is the last scan only for a row that kept the stored hourly scan', () => {
    expect(sinceRead(row({ scoredOn: 'hourly' }), false)).toBe(SCAN);
    expect(sinceRead(row({ scoredOn: undefined }), false)).toBe(SCAN);
  });

  it('is always the previous trading day in Solo, which has no scanner', () => {
    expect(sinceRead(row({ scoredOn: 'hourly' }), true)).toBe(DAILY);
    expect(sinceRead(row({ scoredOn: undefined }), true)).toBe(DAILY);
  });
});

describe('what a row was read from', () => {
  it('is daily, stored or sample, and sample wins in either mode', () => {
    expect(readBasis(row({ scoredOn: 'daily' }), false)).toBe('daily');
    expect(readBasis(row({ scoredOn: undefined }), true)).toBe('daily');
    expect(readBasis(row({ scoredOn: undefined }), false)).toBe('stored');
    expect(readBasis(row({ scoredOn: 'hourly' }), false)).toBe('stored');
    expect(readBasis(row({ sample: true, scoredOn: undefined }), false)).toBe('sample');
    expect(readBasis(row({ sample: true, scoredOn: undefined }), true)).toBe('sample');
    expect(readBasis(row({ sample: true, scoredOn: 'daily' }), false)).toBe('sample');
  });

  it('gives a sample row no "since" words: it never had a scan or a trading day behind it', () => {
    expect(sinceRead(row({ sample: true }), false)).toBe('');
    expect(sinceRead(row({ sample: true }), true)).toBe('');
  });
});

describe("the home board's line under a holding", () => {
  const cases: Array<[number, number]> = [
    [5, 0.2],
    [5, -0.2],
    [-5, 0],
    [0, 0],
  ];

  it('never says "scan" about a daily read', () => {
    for (const [score, hist] of cases) {
      const line = readLine(score, hist, DAILY);
      expect(line).toContain(DAILY);
      expect(line).not.toMatch(/scan/i);
    }
  });

  it('says "since the last scan" for a stored hourly scan', () => {
    for (const [score, hist] of cases) expect(readLine(score, hist, SCAN)).toContain(SCAN);
  });

  it('describes no change for a sample row, in either direction', () => {
    for (const [score, hist] of cases) {
      const line = readLine(score, hist, sinceRead(row({ sample: true }), false));
      expect(line).toBe(SAMPLE_READ_NOTE);
      expect(line).not.toMatch(/scan|trading day|higher|slipped|steady/i);
    }
  });

  it('keeps its four readings and uses no em dash', () => {
    expect(readLine(5, 0.2, DAILY)).toMatch(/^Strengthening - /);
    expect(readLine(5, -0.2, DAILY)).toMatch(/^Setup score grinding higher /);
    expect(readLine(-5, 0, DAILY)).toMatch(/^Cooling off - /);
    expect(readLine(1, 0, DAILY)).toMatch(/^Holding steady - /);
    for (const [score, hist] of cases) expect(readLine(score, hist, DAILY)).not.toContain('—');
  });
});

describe('a score with no trading day before it', () => {
  const MOVES = /rising|higher|slipped|steady|up \d|down \d|since/i;

  it('is not called rising, slipping or steady, beside a row that says "not compared"', () => {
    for (const scoreDelta of [8, 0, -8]) {
      const gap = row({ score: 60, scoreDelta, scoredOn: 'daily', dailyComparison: null });
      for (const solo of [true, false]) {
        expect(rowReadLine(gap, solo)).toBe('Not compared - there is no previous trading day to compare it with.');
        expect(scoreChangeWords(gap, solo)).toBe('no previous trading day to compare it with');
        for (const words of [rowReadLine(gap, solo), scoreChangeWords(gap, solo)]) expect(words).not.toMatch(MOVES);
      }
    }
  });

  it('leaves every other row as it was', () => {
    expect(rowReadLine(row({ score: 60, scoreDelta: 8, histDelta: 0.2, scoredOn: 'daily' }), false)).toBe(readLine(8, 0.2, DAILY));
    expect(rowReadLine(row({ score: 60, scoreDelta: 8, histDelta: 0.2, scoredOn: 'hourly', dailyComparison: null }), false)).toBe(readLine(8, 0.2, SCAN));
    expect(rowReadLine(row({ score: 60, scoreDelta: null, scoredOn: 'daily', dailyComparison: null }), false)).toMatch(/^First scan/);
    expect(rowReadLine(row({ sample: true, scoreDelta: 8, scoredOn: 'daily', dailyComparison: null }), false)).toBe(SAMPLE_READ_NOTE);
  });
});

describe("the charts page's factor card words", () => {
  it('say the direction, the size and the two reads', () => {
    expect(scoreChangeWords(row({ score: 72, scoreDelta: 5, scoredOn: 'daily' }), false)).toBe(`up 5 ${DAILY}`);
    expect(scoreChangeWords(row({ score: 40, scoreDelta: -8, scoredOn: 'hourly' }), false)).toBe(`down 8 ${SCAN}`);
    expect(scoreChangeWords(row({ score: 55, scoreDelta: 0, scoredOn: 'daily' }), false)).toBe(`unchanged ${DAILY}`);
  });

  it('say "sample figures" for a sample row, with no comparison', () => {
    expect(scoreChangeWords(row({ score: 60, scoreDelta: 3, sample: true }), false)).toBe('sample figures');
    expect(scoreChangeWords(row({ score: 60, scoreDelta: 3, sample: true }), true)).toBe('sample figures');
  });

  it('never says "scan" in Solo', () => {
    expect(scoreChangeWords(row({ score: 60, scoreDelta: 3, scoredOn: undefined }), true)).not.toMatch(/scan/i);
  });
});
