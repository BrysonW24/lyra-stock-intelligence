/** Why a holding is flagged, said from its own figures. A walk on 31 Dec found the same standing note given for every one. */
import { describe, expect, it } from 'vitest';
import { flagReason } from '@/lib/portfolio-actions';
import type { PortfolioHolding } from '@/types/scanner';

const STANDING = 'Signal is technical only and does not include earnings, filings, or news context';
const held = (over: Partial<PortfolioHolding>, riskNotes = [STANDING]) =>
  ({ symbol: 'NWR', riskState: 'elevated_risk', signalScore: 20, scoreDelta: -22, unrealisedPnlPercent: 5, rsi: 50, explanation: { action: 'hold', triggeredBecause: [], missingConfirmation: [], riskNotes }, ...over }) as PortfolioHolding;

describe('why a holding is flagged', () => {
  it('gives the fall in the score, and never the standing note', () => {
    expect(flagReason(held({}))).toBe('Its score fell from 42 to 20 since the reading before.');
    expect(flagReason(held({ riskState: 'invalidated', signalScore: 38, scoreDelta: -40 }))).toBe('Its score fell from 78 to 38 since the reading before.');
  });

  it('says only what the scan saw when the change is not known, or a later one is not a fall', () => {
    for (const over of [{ scoreDelta: null }, { signalScore: null }, { scoreDelta: 0 }, { scoreDelta: 6 }]) expect(flagReason(held(over))).toBe('The scan that set this saw its score fall.');
  });

  it('gives the gain and the RSI for an extended one, and nothing when they do not show it', () => {
    expect(flagReason(held({ riskState: 'overextended', unrealisedPnlPercent: 31.24, rsi: 70.4 }))).toBe('It is +31.2% on what you paid, and its RSI is over 70.');
    expect(flagReason(held({ riskState: 'overextended', unrealisedPnlPercent: 18, rsi: 55 }))).toBeNull();
    expect(flagReason(held({ riskState: 'overextended', unrealisedPnlPercent: 31, rsi: 75, splitCheck: 'pending' }))).toBeNull();
    expect(flagReason(held({ riskState: 'overextended', unrealisedPnlPercent: Number.NaN, rsi: 75 }))).toBeNull();
  });

  it('gives a note about this name first, and nothing for a holding with no flag', () => {
    expect(flagReason(held({}, [STANDING, 'Setup score fell from 71 to 55.']))).toBe('Setup score fell from 71 to 55.');
    expect(flagReason(held({ riskState: 'neutral' }))).toBeNull();
  });
});
