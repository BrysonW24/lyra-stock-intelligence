/**
 * The fair-value estimate on the stock page and the page that explains it: off unless FAIR_VALUE_ENABLED is exactly 1.
 * Off, nothing is drawn and nothing is read. Read on the server only.
 */
export const fairValueOn = (): boolean => process.env.FAIR_VALUE_ENABLED?.trim() === '1';

/** The page behind "How this was worked out". */
export const fairValueHref = (symbol: string, basis?: string): string =>
  `/tickers/${encodeURIComponent(symbol)}/fair-value${basis ? `?basis=${encodeURIComponent(basis)}` : ''}`;
