import { describe, expect, it } from 'vitest';
import { buildWorldSnapshot, type DailyBars } from '../compute';
import { WORLD_INSTRUMENTS, type WorldInstrument } from '../instruments';
import { techBreadth } from '@/components/updates/WorldBoardView';

const now = Date.parse('2026-12-24T03:00:00Z');
const day = 86_400;
const bars = (last: number): DailyBars => {
  const closes = [...Array.from({ length: 69 }, () => 100), last];
  const end = Date.parse('2026-12-23T22:00:00Z') / 1000;
  return { closes, times: closes.map((_, i) => end - (69 - i) * day), timezone: 'America/New_York', period: null };
};
const tech = (symbol: string, tech = true): WorldInstrument => ({
  symbol, label: symbol, region: 'us', market: 'US', kind: 'stock', tech,
});

describe('world participation denominator', () => {
  it('keeps configured identities unique and classifies tech explicitly', () => {
    const symbols = WORLD_INSTRUMENTS.map((entry) => entry.symbol);
    expect(new Set(symbols).size).toBe(symbols.length);
  });
  it('counts only measured classified instruments, with complete-feed control', () => {
    const instruments = [tech('A'), tech('B'), tech('C'), tech('OTHER', false)];
    const complete = buildWorldSnapshot(new Map([['A', bars(-2 + 100)], ['B', bars(99)], ['C', bars(97)], ['OTHER', bars(101)]]), now, instruments);
    expect(techBreadth(complete.moves)).toMatch(/^3 of 3 tech names down/);
    const missing = buildWorldSnapshot(new Map([['A', bars(98)], ['B', bars(99)], ['OTHER', bars(101)]]), now, instruments);
    expect(missing.missing).toContain('C');
    expect(techBreadth(missing.moves)).toMatch(/^2 of 2 tech names down/);
  });
});
