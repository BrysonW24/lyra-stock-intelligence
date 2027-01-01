/** The history collector runs independently. Only expose counts once the first complete day has been verified. */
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
