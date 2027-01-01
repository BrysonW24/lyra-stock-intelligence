import { describe, expect, it } from 'vitest';
import type { InstrumentMove } from '@/lib/world/compute';
import { pulse } from '../pulse';

const now = Date.parse('2026-12-29T12:00:00Z');
const market = (symbol: string, session: string, change1d: number, more: Partial<InstrumentMove> = {}): InstrumentMove => ({
  symbol, label: symbol, region: 'us', market: 'NYSE', kind: 'index', tech: false, smallCap: false,
  last: 100, session, trading: false, unit: 'percent', change1d, change5d: 0, change20d: 0,
  fromHigh: null, flags: [], ...more,
});

describe('pulse duplicate market reads', () => {
  it('chooses the fresher session in either input order and keeps another market', () => {
    const old = market('^GSPC', '2026-12-24', 1);
    const fresh = market('^GSPC', '2026-12-29', -1);
    const other = market('^NDX', '2026-12-29', 2);
    for (const moves of [[old, fresh, other], [fresh, old, other]]) {
      expect(pulse(moves, 'morning', '2026-12-29', now)?.rows.map(({ move }) => [move.symbol, move.change1d]))
        .toEqual([['^GSPC', -1], ['^NDX', 2]]);
    }
  });
  it('withholds same-time conflicting figures but retains another market', () => {
    const a = market('^GSPC', '2026-12-29', 1);
    const b = market('^GSPC', '2026-12-29', -1);
    const other = market('^NDX', '2026-12-29', 2);
    for (const moves of [[a, b, other], [b, a, other]]) {
      expect(pulse(moves, 'morning', '2026-12-29', now)?.rows.map(({ move }) => move.symbol)).toEqual(['^NDX']);
    }
  });
  it('rejects stale or future sessions even with a trading flag', () => {
    const stale = market('^GSPC', '2026-12-01', 1, { trading: true, movingAt: '2026-12-01T12:00:00Z' });
    expect(pulse([stale], 'morning', '2026-12-29', now)).toBeNull();
    for (const session of ['2026-12-01', '2026-12-30', '2026-12-32']) {
      const bad = market('^GSPC', session, 1, { trading: true });
      expect(pulse([bad], 'noon', '2026-12-29', now)).toBeNull();
    }
  });
  it('uses instants across time zones and excludes future quotes from the table and folded list', () => {
    const older = market('^GSPC', '2026-12-29', 1, { trading: true, movingAt: '2026-12-29T18:00:00+11:00' });
    const newer = { ...older, change1d: 2, movingAt: '2026-12-29T08:00:00Z' };
    const future = { ...older, change1d: 3, movingAt: '2026-12-29T12:01:00Z' };
    for (const moves of [[older, newer, future], [future, newer, older]]) {
      const result = pulse(moves, 'noon', '2026-12-29', now);
      expect(result?.rows.map((r) => r.move.change1d)).toEqual([2]);
      expect(result?.rest).toBe('');
    }
  });
});
