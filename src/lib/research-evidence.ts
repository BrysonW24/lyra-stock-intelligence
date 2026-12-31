import 'server-only';
import { bigInvestorRows } from '@/components/tickers/big-investors';
import { eventsNow } from '@/components/tickers/read-events';
import type { NewItem } from '@/components/tickers/what-is-new';
import { tradingCurrency } from '@/lib/fx';
import { getInvestorsRead } from '@/lib/investor-filings';
import { localDayIso, noYear } from '@/lib/local-day';
import { readCompanyNews } from '@/lib/news/company-news';
import type { EvidenceRead, FoundEvidence } from '@/lib/research-evidence-types';

/**
 * What Lyra has stored about one company that a reader could set against their question: its filings, insider
 * purchases, US contracts, headlines and what the big investors it follows did. It reads what is kept, writes
 * nothing and asks nobody outside. It says what was read and what was not, so "nothing new" is said only after a look.
 */

/** Older than this, the last read of a company's headlines says nothing about today. */
const NEWS_OLD_MS = 3 * 86_400_000;

const SOURCE: Record<NewItem['kind'], string> = {
  insider: 'SEC insider filing', contract: 'US contract', results: 'SEC filing', deal: 'SEC filing', funding: 'SEC filing',
};
const link = (href: string | undefined) => (href && /^https?:\/\//.test(href) ? { href } : {});

export async function readEvidence(symbol: string, now = new Date()): Promise<EvidenceRead> {
  const us = tradingCurrency(symbol) === 'USD';
  const [events, news, funds] = await Promise.all([
    us ? eventsNow(symbol).catch(() => null) : null,
    readCompanyNews(symbol),
    us ? getInvestorsRead().catch(() => null) : null,
  ]);
  const items: FoundEvidence[] = [];
  const read: string[] = [];
  const failed: string[] = [];
  const say = (kind: string, ok: boolean) => (ok ? read : failed).push(kind);

  if (us) {
    // A day-old list is kept for a store that did not answer, so it counts as not read now.
    const missed = new Set([...(events?.failed ?? []), ...(events?.old ?? []).map(({ kind }) => kind)]);
    for (const item of events?.items ?? []) {
      const late = item.kind === 'insider' || item.kind === 'contract';
      items.push({ id: item.id, title: item.value ? `${item.title}, ${item.value}` : item.title, source: SOURCE[item.kind], day: item.day, ...link(item.href), ...(late ? { late: true as const } : {}) });
    }
    // Filings are read for scanned companies only: for any other, nothing is said of them.
    if (!events || events.filings) say('filings', Boolean(events) && events!.filings === 'read' && !missed.has('results'));
    say('insider purchases', Boolean(events) && !missed.has('insider purchases'));
    say('contracts', Boolean(events) && !missed.has('contracts'));
    say('fund changes', Boolean(funds) && !funds!.failed);
    for (const investor of funds && !funds.failed ? funds.investors : []) {
      const [row] = bigInvestorRows([investor], symbol, now);
      // Only a change is evidence: a holding that stayed as it was says "held".
      if (!row || row.title.endsWith(' held')) continue;
      items.push({
        id: `fund:${investor.id}:${investor.periodEnd}`,
        title: row.value ? `${row.title}, ${row.value}` : row.title,
        source: `SEC fund filing, to ${noYear(investor.periodEnd)}`,
        day: investor.filingDate.slice(0, 10),
        ...link(row.href),
      });
    }
  }
  if (news) {
    const readAt = news.status === 'read' && news.readAt ? Date.parse(news.readAt) : null;
    if (news.status === 'read') {
      for (const story of news.stories) {
        items.push({ id: `headline:${story.sourceUrl ?? `${story.sourceName}:${story.headline}`}`, title: story.headline, source: `Headline, ${story.sourceName}`, day: localDayIso(new Date(story.publishedAt)), ...link(story.sourceUrl) });
      }
    }
    // Never read for this company: nothing is said of headlines.
    if (news.status === 'unavailable' || readAt !== null) say('headlines', readAt !== null && now.getTime() - readAt < NEWS_OLD_MS);
  }
  return { items: items.filter(({ day }) => /^\d{4}-\d{2}-\d{2}$/.test(day)), read, failed };
}
