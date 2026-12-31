/** Lyra-walk, 31 Dec: "Risk raised" gave the engine's standing note as its reason, on every holding it flagged. */
import { describe, expect, it } from 'vitest';
import { demoDashboardData } from '@/lib/demo-data';
import { riskReason } from '@/lib/portfolio-actions';
import type { PortfolioHolding } from '@/types/scanner';

const STANDING = 'Signal is technical only and does not include earnings, filings, or news context';
const holding = (over: Partial<PortfolioHolding>, riskNotes = [STANDING]): PortfolioHolding => ({
  ...demoDashboardData.portfolio[0]!,
  symbol: 'NWR',
  signalScore: 37,
  scoreDelta: -12,
  unrealisedPnlPercent: 4,
  rsi: 48,
  explanation: { action: 'do_not_add', triggeredBecause: [], missingConfirmation: [], riskNotes },
  ...over,
});

describe('why a holding is flagged', () => {
  it.each<[string, Partial<PortfolioHolding>, string]>([
    ['a weakening setup', { riskState: 'elevated_risk' }, 'The setup is weakening: its score fell 12 points to 37.'],
    ['one whose change is on other prices', { riskState: 'elevated_risk', scoreDelta: null, changeLeftOut: true }, 'The setup is weakening: its score is 37.'],
    ['a broken setup', { riskState: 'invalidated' }, 'It was a strong setup, and its score has fallen to 37.'],
    ['a stretched gain', { riskState: 'overextended', unrealisedPnlPercent: 31.4, rsi: 76.2 }, 'It is up 31% on what you paid, and its RSI is high at 76.'],
    ['a stretched gain its own figures no longer show', { riskState: 'overextended', unrealisedPnlPercent: 18, rsi: 55 }, 'Score 37 (-12).'],
    ['no score stored', { riskState: 'elevated_risk', signalScore: null, scoreDelta: null }, 'NWR has no score yet.'],
  ])('%s', (_case, over, words) => {
    expect(riskReason(holding(over))).toBe(words);
    expect(riskReason(holding(over, []))).toBe(words);
  });

  it('keeps a note written about this holding', () => {
    expect(riskReason(holding({ riskState: 'elevated_risk' }, [STANDING, 'Setup score fell from 71 to 48']))).toBe('Setup score fell from 71 to 48');
  });
});
