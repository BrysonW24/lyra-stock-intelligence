/** Fictional statements: saved cash that is missing or zero, and exchange rates that are fresh, stale or missing. */
import { describe, expect, it } from 'vitest';
import { bookTotals, convert, fxFromAudUsd } from '@/lib/portfolio-totals';

type Case = { id: string; cashAUD: number | null; fx: { rate: number | null; day: string; state: string } };
const FRESH = { rate: 0.67, day: '2026-12-23', state: 'fresh' };
const cases: Case[] = [
  { id: 'S01', cashAUD: 100, fx: FRESH },
  { id: 'S05', cashAUD: 100, fx: { rate: 0.65, day: '2026-12-11', state: 'stale' } },
  { id: 'S06', cashAUD: 100, fx: { rate: null, day: '2026-12-23', state: 'missing' } },
  { id: 'S07', cashAUD: null, fx: FRESH },
  { id: 'S08', cashAUD: 0, fx: FRESH },
];
const byId = (id: string) => { const row = cases.find(c => c.id === id); if (!row) throw new Error(`missing ${id}`); return row; };

describe('fictional statement cash and FX timing', () => {
  it('keeps missing cash distinct from saved zero; neither invents a cash contribution', () => {
    const missing = byId('S07');
    const zero = byId('S08');
    expect(missing.cashAUD).toBeNull();
    expect(zero.cashAUD).toBe(0);
    const noCash = bookTotals([], 'AUD', missing.cashAUD ?? 0, null);
    const zeroCash = bookTotals([], 'AUD', zero.cashAUD!, null);
    expect(noCash.value).toBe(0);
    expect(zeroCash.value).toBe(0);
    // Equal arithmetic does not establish equal provenance: caller must retain cashAUD=null.
  });

  it('uses only a dated, available AUD to USD rate; conversion itself does not decide freshness', () => {
    const fresh = byId('S01').fx;
    const missing = cases.find(c => c.fx.state === 'missing');
    const stale = cases.find(c => c.fx.state === 'stale');
    expect(fresh).toMatchObject({ rate: 0.67, day: '2026-12-23', state: 'fresh' });
    const rate = fxFromAudUsd(fresh.rate, fresh.day);
    expect(rate?.asOf).toBe(fresh.day);
    expect(convert(510, 'AUD', 'USD', rate)).toBeCloseTo(341.7, 8);
    expect(convert(341.7, 'USD', 'AUD', rate)).toBeCloseTo(510, 8);
    expect(missing).toBeDefined();
    expect(convert(510, 'AUD', 'USD', null)).toBeNull();
    expect(stale).toBeDefined();
    expect(stale!.fx.day).not.toBe(fresh.day);
    // A stale rate may be mathematically usable; only a caller freshness gate can approve it.
    expect(convert(510, 'AUD', 'USD', fxFromAudUsd(stale!.fx.rate, stale!.fx.day))).not.toBeNull();
  });
});
