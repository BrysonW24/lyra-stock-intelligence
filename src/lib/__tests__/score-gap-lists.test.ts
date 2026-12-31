import { describe, expect, it } from 'vitest';
import { actionStateFacts } from '@/lib/action-state-facts';
import { demoDashboardData } from '@/lib/demo-data';
import { signalsForStory } from '@/lib/market-story/load';
import { derivePrimeSetups, risingNote } from '@/lib/prime-setups';
import { changeFields, watchedChange } from '@/lib/score-comparison';
import { setupChanges } from '@/lib/setup-changes';
import type { SignalRow } from '@/types/scanner';

/** A daily score whose earlier close is not the trading day before: `dailyComparison` is null. */
const gapped: SignalRow = { ...demoDashboardData.signals[0]!, symbol: 'GAPD', sample: false, scoredOn: 'daily', dailyComparison: null, score: 75, scoreDelta: 17 };
/** The same change from the stored scan, which is compared with its own last scan. */
const scanned: SignalRow = { ...gapped, symbol: 'SCAN', scoredOn: undefined, dailyComparison: undefined };
const first: SignalRow = { ...gapped, symbol: 'FRST', scoreDelta: null };

describe('a change across a missing trading day, outside the Radar table', () => {
  it('is left out of a holding or a watched name, and marked so it is not called a first scan', () => {
    expect(changeFields(gapped)).toEqual({ scoreDelta: null, changeLeftOut: true });
    expect(changeFields(scanned)).toEqual({ scoreDelta: 17 });
    expect(changeFields(first)).toEqual({ scoreDelta: null });
  });

  it('is said in words on a watched name', () => {
    const said = (signal: SignalRow) => watchedChange({ signalScore: signal.score, ...changeFields(signal) });
    expect(said(gapped)).toBe('not compared');
    expect(said(scanned)).toBe('+17');
    expect(said(first)).toBe('first scan');
  });

  it('is not told as a change in the facts beside a name', () => {
    expect(actionStateFacts(gapped).change).toBe('not compared');
    expect(actionStateFacts(scanned).change).toBe('+17 points');
  });

  it('does not make a name new above the strong line', () => {
    expect(setupChanges([gapped], 70)).toEqual([]);
    expect(setupChanges([scanned], 70)).toEqual([{ symbol: 'SCAN', score: 75, kind: 'New' }]);
  });

  it('does not mark a name as rising or closing in', () => {
    const quiet = { status: 'no_signal' as const, score: 60, rsi: 50, rsiDelta: 1, histDelta: 1, volumeRatio: 1.2 };
    expect(risingNote({ ...scanned, ...quiet })).toBe('No signal yet, rising');
    expect(risingNote({ ...gapped, ...quiet })).toBeNull();
    const { approaching } = derivePrimeSetups([{ ...gapped, ...quiet }, { ...scanned, ...quiet }]);
    expect(approaching.map((x) => x.signal.symbol)).toEqual(['SCAN']);
  });

  it('does not reach the market story as a figure', () => {
    const [story] = signalsForStory({ ...demoDashboardData, signals: [gapped] });
    expect(story).toMatchObject({ scoreDelta: null, changeLeftOut: true });
  });
});
