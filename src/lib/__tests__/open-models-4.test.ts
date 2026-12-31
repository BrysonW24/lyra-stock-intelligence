import { describe, expect, it } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '@/lib/world/compute';
import { techBreadth } from '@/components/updates/WorldBoardView';
import type { WorldInstrument } from '@/lib/world/instruments';

const now = Date.parse('2026-12-24T03:00:00Z');
const instrument = (symbol: string, tech: boolean): WorldInstrument =>
  ({ symbol, label: symbol, region: 'us', market: 'US', kind: 'index', tech });
const bars = (date: string, endValue: number): DailyBars => {
  const closes = [...Array.from({ length: 69 }, () => 100), endValue];
  const end = Date.parse(date + 'T22:00:00Z') / 1000;
  return { closes, times: closes.map((_, i) => end - (69 - i) * 86_400),
    timezone: 'America/New_York', period: null };
};
describe('one exchange is one session behind', () => {
  it('shows the current-day measured numerator, denominator and date together', () => {
    const instruments = [instrument('CURRENT-A', true), instrument('CURRENT-B', true), instrument('OLD-INDEX', true)];
    const source = new Map([
      ['CURRENT-A', bars('2026-12-23', 98)],
      ['CURRENT-B', bars('2026-12-23', 99)],
      ['OLD-INDEX', bars('2026-12-22', 95)],
    ]);
    const snapshot = buildWorldSnapshot(source, now, instruments);
    expect(snapshot.regions.find((r) => r.region === 'us')?.session).toBe('2026-12-23');
    expect(snapshot.moves.map((m) => m.symbol)).toContain('OLD-INDEX');
    const headline = techBreadth(snapshot.moves);
    expect(headline).toMatch(/^2 of 2 tech names down/);
    expect(headline).toContain('23 Dec');
    expect(headline).not.toContain('22 Dec');
  });
});
