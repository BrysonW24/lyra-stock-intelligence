import { describe, expect, it } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '@/lib/world/compute';
import { techBreadth } from '@/components/updates/WorldBoardView';
import type { WorldInstrument } from '@/lib/world/instruments';

const now = Date.parse('2026-12-24T03:00:00Z');
const mk = (symbol: string, tech: boolean): WorldInstrument =>
  ({ symbol, label: symbol, region: 'us', market: 'US', kind: 'index', tech });
const bars = (date: string, last: number): DailyBars => {
  const closes = [...Array.from({ length: 69 }, () => 100), last];
  const end = Date.parse(date + 'T22:00:00Z') / 1000;
  return { closes, times: closes.map((_, i) => end - (69 - i) * 86_400),
    timezone: 'America/New_York', period: null };
};
describe('regional vote and duplicate metadata', () => {
  const source = new Map([['A', bars('2026-12-23', 102)], ['B', bars('2026-12-22', 99)]]);
  it('valid unique tie elects later session independent of order', () => {
    for (const list of [[mk('A', true), mk('B', false)], [mk('B', false), mk('A', true)]]) {
      const snapshot = buildWorldSnapshot(source, now, list);
      expect(snapshot.regions.find((r) => r.region === 'us')?.session).toBe('2026-12-23');
      expect(snapshot.moves).toHaveLength(2);
    }
  });
  it('conflicting duplicate classification cannot silently change breadth by input order', () => {
    const classified = mk('A', true), unclassified = mk('A', false), b = mk('B', false);
    const first = buildWorldSnapshot(source, now, [classified, unclassified, b]);
    const second = buildWorldSnapshot(source, now, [unclassified, classified, b]);
    expect(first.regions.find((r) => r.region === 'us')?.session)
      .toBe(second.regions.find((r) => r.region === 'us')?.session);
    expect(techBreadth(first.moves)).toEqual(techBreadth(second.moves));
  });
});
