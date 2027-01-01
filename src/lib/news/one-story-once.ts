/** The rule Latest news and Market Story join copies by, for a page that lists stories itself. */
import { outletBadge } from '@/lib/news/outlet-name';
import type { IntelligenceItem } from '@/lib/intelligence';
import { groupReports, type DisputedReport, type HeadlineLink } from '@/lib/market-story/distinct-reports';

/**
 * One company's stories, newest first, each headline once with the other outlets that ran it. Every story here is on the
 * one company, so two outlets' copies join even where one of them names another company too.
 */
export function companyStoriesOnce(symbol: string, stories: readonly IntelligenceItem[], limit: number) {
  const disputed: HeadlineLink[] = [];
  const groups = groupReports(stories, (item) => ({
    title: item.headline, publisher: item.sourceName, opensAt: outletBadge(item), url: item.sourceUrl, originalUrl: item.originalUrl, publishedAt: item.publishedAt, symbols: [symbol], named: item.tickers, summary: item.summary,
  }), limit, (report) => disputed.push(report));
  return { groups, disputed };
}

/** Stories on many companies, each headline once. Copies join only where they name the same companies. */
export function storiesOnce(stories: readonly IntelligenceItem[]) {
  const disputed: DisputedReport[] = [];
  const groups = groupReports(stories, (item) => ({
    title: item.headline, publisher: item.sourceName, opensAt: outletBadge(item), url: item.sourceUrl, originalUrl: item.originalUrl, publishedAt: item.publishedAt, symbols: item.tickers, summary: item.summary,
  }), Infinity, (report, symbols) => disputed.push({ ...report, symbols }));
  return { groups, disputed };
}

/** The stories Latest news leaves off because a correction and what it corrects carry one time. */
export const disputedStories = (stories: readonly IntelligenceItem[]): DisputedReport[] => storiesOnce(stories).disputed;
