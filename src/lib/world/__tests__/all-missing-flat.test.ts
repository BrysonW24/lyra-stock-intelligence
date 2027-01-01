import { describe, expect, it } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '../compute';
import type { WorldInstrument } from '../instruments';
import { techBreadth } from '@/components/updates/WorldBoardView';

const now = Date.parse('2026-12-24T03:00:00Z');
const day = 86_400;
const instruments: WorldInstrument[] = [
  { symbol: 'FAKE-A', label: 'A', region: 'us', market: 'US', kind: 'stock', tech: true },
  { symbol: 'FAKE-B', label: 'B', region: 'us', market: 'US', kind: 'stock', tech: true },
];
function bars(): DailyBars {
  const closes = Array.from({ length: 70 }, () => 100);
  const end = Date.parse('2026-12-23T22:00:00Z') / 1000;
  return { closes, times: closes.map((_, i) => end - (69 - i) * day),
    timezone: 'America/New_York', period: null };
}

describe('no measured market and measured flat market differ', () => {
  it('all missing: no measured moves, no denominator, both sources marked missing', () => {
    const snapshot = buildWorldSnapshot(new Map(), now, instruments);
    expect(snapshot.moves).toHaveLength(0);
    expect(snapshot.missing).toEqual(['A', 'B']);
    expect(techBreadth(snapshot.moves)).toBeUndefined();
  });
  it('valid flat: two measured moves remain, though no directional headline appears', () => {
    const snapshot = buildWorldSnapshot(new Map([['FAKE-A', bars()], ['FAKE-B', bars()]]), now, instruments);
    expect(snapshot.missing).toEqual([]);
    expect(snapshot.moves).toHaveLength(2);
    expect(snapshot.moves.map((move) => move.change1d)).toEqual([0, 0]);
    expect(techBreadth(snapshot.moves)).toBeUndefined();
  });
});
