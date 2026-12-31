import { describe, expect, it } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '@/lib/world/compute';
import type { WorldInstrument } from '@/lib/world/instruments';

const now = Date.parse('2026-12-24T03:00:00Z');
const day = 86_400;
const instrument = (symbol: string): WorldInstrument =>
  ({ symbol, label: symbol, region: 'us', market: 'US', kind: 'index', tech: false });
function bars(endDay: string): DailyBars {
  const closes = Array.from({ length: 70 }, () => 100);
  const end = Date.parse(endDay + 'T22:00:00Z') / 1000;
  return { closes, times: closes.map((_, i) => end - (69 - i) * day),
    timezone: 'America/New_York', period: null };
}

describe('one instrument, one regional-day vote', () => {
  it('a duplicated older non-tech symbol cannot change the winning day', () => {
    const a = instrument('A'), b = instrument('B');
    const source = new Map([['A', bars('2026-12-23')], ['B', bars('2026-12-22')]]);
    const valid = buildWorldSnapshot(source, now, [a, b]);
    const duplicate = buildWorldSnapshot(source, now, [a, b, b]);
    expect(valid.regions.find((r) => r.region === 'us')?.session).toBe('2026-12-23');
    expect(duplicate.regions.find((r) => r.region === 'us')?.session).toBe('2026-12-23');
    expect(duplicate.moves.map((move) => move.symbol)).toEqual(['A', 'B']);
  });
});
