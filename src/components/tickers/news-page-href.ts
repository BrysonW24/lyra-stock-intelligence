/**
 * Whether the page that counts a company's stories is open, and the row that leads to it: off unless
 * NEWS_COUNTS_ENABLED is exactly 1. Its pictures are drawn from Finnhub's stories, and its terms are not settled yet.
 * Read on the server only.
 */
export const newsCountsOn = (): boolean => process.env.NEWS_COUNTS_ENABLED?.trim() === '1';

/** What a tap on "In the news" picks: one day's stories, one outlet's, or every one. */
export type Pick = { day: string } | { outlet: string } | { all: true } | null;

/** The page itself, or the page with those stories listed, opened at the list. */
export function newsPageHref(symbol: string, pick: Pick = null): string {
  const page = `/tickers/${encodeURIComponent(symbol)}/news`;
  if (!pick) return page;
  const query = new URLSearchParams('all' in pick ? { all: '1' } : pick);
  return `${page}?${query.toString()}#stories`;
}
