/** Whose prices the last finished scan left behind: the count in the top bar, and the same one Stored data gives. */
import { describe, expect, it } from 'vitest';
import { latePrices } from '@/lib/scan-coverage';
import { assessScan } from '@/lib/scan-health';

const now = Date.parse('2026-12-22T02:50:00Z');
const close = '2026-12-21T20:30:00+00:00';
const hourBefore = '2026-12-21T19:30:00+00:00';

function run(scored: string[], held: string[] = [], tooNew: string[] = []) {
  return {
    status: 'success' as const, timeframe: '1h', started_at: '2026-12-22T02:24:32Z', finished_at: '2026-12-22T02:27:58Z',
    tickers_scanned: scored.length, signals_created: scored.length,
    payload: {
      symbols_scanned: scored, symbols_not_scored: held, symbols_failed: [],
      scan_coverage: {
        version: 1, universe: 'active_scan_tickers', listed_count: scored.length + held.length + tooNew.length,
        scored_count: scored.length, price_only_count: tooNew.length, price_only_symbols: tooNew,
      },
    } as Record<string, unknown>,
  };
}
const row = (symbol: string, at: string | null = close, extra: object = {}) => ({
  symbol, country: 'US', is_active: true, scan_enabled: true, scan_timeframe: '1h' as string | null,
  stock_signals: at ? [{ candle_time: at, signal_score: 60 }] : [], ...extra,
});

describe('latePrices', () => {
  it('names a company the scan held back, one an hour behind and one with no score, each once', () => {
    const scan = run(['AMD', 'MU', 'NVDA'], ['DELL']);
    const rows = [row('AMD', hourBefore), row('DELL', hourBefore), row('MU', null), row('NVDA')];
    expect(latePrices(scan, rows)).toEqual({ names: ['AMD', 'DELL', 'MU'], of: 4 });
    // Stored data's own check gives the same number.
    expect(assessScan(scan, rows, rows.length, now)).toMatchObject({ status: 'partial', enabled: 4, notUpToDate: 3 });
  });

  it('says none when every price is the newest, a name too new to score included', () => {
    expect(latePrices(run(['AMD', 'NVDA'], [], ['NEWCO']), [row('AMD'), row('NEWCO', null), row('NVDA')])).toEqual({ names: [], of: 3 });
  });

  it('does not call a name late because the next scan has already refreshed it, or the rest late beside it', () => {
    const rows = [row('AMD', '2026-12-22T14:30:00+00:00'), row('MU'), row('NVDA')];
    expect(latePrices(run(['AMD', 'MU', 'NVDA']), rows)).toEqual({ names: [], of: 3 });
  });

  it('counts only US names scanned by the hour', () => {
    const rows = [
      row('BHP.AX', null), row('SLOW', null, { scan_timeframe: '1d' }), row('OFF', null, { scan_enabled: false }),
      row('GONE', null, { is_active: false }), row('NVDA', close, { scan_timeframe: null }),
    ];
    expect(latePrices(run(['NVDA']), rows)).toEqual({ names: [], of: 1 });
  });

  it('is not known without a finished scan, its record or any stored score', () => {
    const rows = [row('NVDA')];
    expect(latePrices(null, rows)).toBeNull();
    expect(latePrices({ ...run(['NVDA']), status: 'failed' }, rows)).toBeNull();
    expect(latePrices({ ...run(['NVDA']), finished_at: null }, rows)).toBeNull();
    expect(latePrices({ ...run(['NVDA']), payload: null }, rows)).toBeNull();
    expect(latePrices(run(['NVDA']), [])).toBeNull();
    expect(latePrices(run(['NVDA']), [row('NVDA', null)])).toBeNull();
  });
});
