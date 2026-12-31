/** The rule Latest news and Market Story join copies by, for a page that lists stories itself. */
import type { IntelligenceItem } from '@/lib/intelligence';
import { groupReports, type DisputedReport, type HeadlineLink } from '@/lib/market-story/distinct-reports';

/**
 * One company's stories, newest first, each headline once with the other outlets that ran it. Every story here is on the
 * one company, so two outlets' copies join even where one of them names another company too.
 */
export function companyStoriesOnce(symbol: string, stories: readonly IntelligenceItem[], limit: number) {
  const disputed: HeadlineLink[] = [];
  const groups = groupReports(stories, (item) => ({
    title: item.headline, publisher: item.sourceName, url: item.sourceUrl, publishedAt: item.publishedAt, symbols: [symbol],
  }), limit, (report) => disputed.push(report));
  return { groups, disputed };
}

/** The stories Latest news leaves off because a correction and what it corrects carry one time. */
export function disputedStories(stories: readonly IntelligenceItem[]): DisputedReport[] {
  const disputed: DisputedReport[] = [];
  groupReports(stories, (item) => ({
    title: item.headline, publisher: item.sourceName, url: item.sourceUrl, publishedAt: item.publishedAt, symbols: item.tickers,
  }), Infinity, (report, symbols) => disputed.push({ ...report, symbols }));
  return disputed;
}
