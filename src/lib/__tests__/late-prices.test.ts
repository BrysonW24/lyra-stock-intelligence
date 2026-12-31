/** The names with no new price: the count in the top bar. Left behind by the scan, and not read by the page either. */
import { describe, expect, it } from 'vitest';
import { lateNames, latePrices as onPage, tickerPageState } from '@/lib/scan-coverage';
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

/** A page whose own daily read brought nothing, unless the test gives rows. */
const latePrices = (scan: Parameters<typeof onPage>[0], rows: Parameters<typeof onPage>[1], shown: Parameters<typeof onPage>[2] = []) => onPage(scan, rows, shown);
const drawn = (symbol: string, priceDay: string) => ({ symbol, scoredOn: 'daily' as const, priceDay });

describe('latePrices', () => {
  it('does not count a name the scan left behind when the page has read its newest price', () => {
    const scan = run(['AMD', 'MU', 'NVDA'], ['DELL']);
    const rows = [row('AMD', hourBefore), row('DELL', hourBefore), row('MU', null), row('NVDA')];
    const shown = [drawn('AMD', '2026-12-21'), drawn('DELL', '2026-12-18'), drawn('NVDA', '2026-12-21')];
    // DELL's own daily price stopped too, and MU was not read at all.
    expect(latePrices(scan, rows, shown)).toEqual({ names: ['DELL', 'MU'], of: 4 });
    // The day is the US names' own: an Australian close can be a day ahead.
    expect(latePrices(scan, rows, [...shown, drawn('BHP.AX', '2026-12-22')])).toEqual({ names: ['DELL', 'MU'], of: 4 });
    // A sample's day is made up, and a row still on the hourly scan's price has read nothing newer.
    expect(latePrices(scan, rows, [{ ...drawn('AMD', '2026-12-21'), sample: true }, { symbol: 'DELL' }])).toEqual({ names: ['AMD', 'DELL', 'MU'], of: 4 });
  });

  it('counts a name the scan left behind when every daily price on the page is still the day before\'s', () => {
    const rows = [row('AMD'), row('DELL', '2026-12-18T20:30:00+00:00')];
    const shown = [drawn('AMD', '2026-12-18'), drawn('DELL', '2026-12-18')];
    expect(latePrices(run(['AMD'], ['DELL']), rows, shown)).toEqual({ names: ['DELL'], of: 2 });
  });

  it('leaves out a bar the next scan has begun to save when it works out the newest day', () => {
    const rows = [row('AMD', '2026-12-22T14:30:00+00:00'), row('DELL', hourBefore), row('NVDA')];
    const shown = [drawn('AMD', '2026-12-21'), drawn('DELL', '2026-12-21'), drawn('NVDA', '2026-12-21')];
    expect(latePrices(run(['AMD', 'DELL', 'NVDA']), rows, shown)).toEqual({ names: [], of: 3 });
  });

  it('does not count a name whose daily price is a day behind when the scan has its newest hour', () => {
    expect(latePrices(run(['AMD', 'NVDA']), [row('AMD'), row('NVDA')], [drawn('AMD', '2026-12-18'), drawn('NVDA', '2026-12-21')])).toEqual({ names: [], of: 2 });
  });

  it('names a company the scan held back, one an hour behind and one with no score, each once', () => {
    const scan = run(['AMD', 'MU', 'NVDA'], ['DELL']);
    const rows = [row('AMD', hourBefore), row('DELL', hourBefore), row('MU', null), row('NVDA')];
    expect(latePrices(scan, rows)).toEqual({ names: ['AMD', 'DELL', 'MU'], of: 4 });
    // With nothing newer on the page, it is the number Stored data's own check of the scan gives.
    expect(assessScan(scan, rows, rows.length, now)).toMatchObject({ status: 'partial', enabled: 4, notUpToDate: 3 });
  });

  it('says none when every price is the newest, a name too new to score included', () => {
    expect(latePrices(run(['AMD', 'NVDA'], [], ['NEWCO']), [row('AMD'), row('NEWCO', null), row('NVDA')])).toEqual({ names: [], of: 3 });
  });

  it('does not call a name late because the next scan has already refreshed it, or the rest late beside it', () => {
    const rows = [row('AMD', '2026-12-22T14:30:00+00:00'), row('MU'), row('NVDA')];
    expect(latePrices(run(['AMD', 'MU', 'NVDA']), rows)).toEqual({ names: [], of: 3 });
  });

  it('dates each late name by its last price: the page\'s own read, else the scan\'s bar on the exchange\'s day', () => {
    const rows = [{ ...row('DELL', '2026-12-18T00:30:00+00:00'), company_name: 'Dell' }, row('MU', null), row('SMCI', hourBefore)];
    expect(lateNames({ names: ['DELL', 'MU', 'SMCI'], of: 9 }, rows, [drawn('SMCI', '2026-12-18')])).toEqual([
      { symbol: 'DELL', companyName: 'Dell', priceDay: '2026-12-17' },
      { symbol: 'MU', companyName: 'MU', priceDay: null },
      { symbol: 'SMCI', companyName: 'SMCI', priceDay: '2026-12-18' },
    ]);
    expect(lateNames(null, rows, [])).toEqual([]);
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

it('opens the page of a name with no new price, though it has no row, and never of one that has gone', () => {
  const scan = { signals: [{ symbol: 'NVDA' }], late: [{ symbol: 'WOLF' }] };
  expect(tickerPageState('wolf', scan)).toBe('scanned');
  expect(tickerPageState('WOLF', { ...scan, retiredSymbols: ['WOLF'] })).toBe('not-scanned');
  expect(tickerPageState('ZZZZ', scan)).toBe('not-scanned');
});
