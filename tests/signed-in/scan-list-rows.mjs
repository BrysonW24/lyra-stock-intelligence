/**
 * What Settings draws beside its list (learn-settings-v3.html): how many names the last scan scored, and four names kept
 * on file that it does not scan. One reader has them, over the made-up scan in rows.json, so no other screen's pictures
 * change. The companies are real and the counts are the made-up scan's own.
 */
export const SCAN_LIST_READER = '00000000-0000-4000-8000-0000000005ca';
/** This reader's list cannot be read at all: stand-in.mjs refuses them the scan's runs. */
export const NO_SCAN_READER = '00000000-0000-4000-8000-0000000005cf';

const ON_FILE = [
  ['EL', 'Estee Lauder'],
  ['F', 'Ford Motor'],
  ['T', 'AT&T'],
  ['VZ', 'Verizon Communications'],
];

export function scanListRows(now, scan) {
  const ago = (minutes) => new Date(now - minutes * 60_000).toISOString();
  const listed = scan.names.length;
  return {
    stock_tickers: ON_FILE.map(([symbol, company]) => ({
      only_for: SCAN_LIST_READER, symbol, company_name: company, name: company, is_active: true, scan_enabled: false, exchange: 'NYSE', currency: 'USD', newest: [], older: [], stock_signals: [],
    })),
    stock_scanner_runs: [{
      only_for: SCAN_LIST_READER, job_name: 'hourly_stock_scanner', timeframe: '1h', started_at: ago(7), finished_at: ago(5), status: 'success', tickers_scanned: listed, candles_saved: listed,
      indicators_saved: listed, signals_created: listed, portfolio_overlays_created: 0, watchlist_overlays_created: 0, alerts_sent: 0,
      payload: { scan_coverage: { version: 1, universe: 'active_scan_tickers', listed_count: listed, scored_count: listed, price_only_count: 0 } },
    }],
  };
}
