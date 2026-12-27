/**
 * Whose prices a stored source is, in the words a message prints, or null for a feed Lyra has no words for. A message
 * names the feed only from here, so changing the scan's feed can never leave it crediting the old one.
 */
export const feedName = (source: unknown): string | null => (source === 'yfinance' ? 'Yahoo Finance' : null);
