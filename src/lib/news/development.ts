import type { IntelligenceItem } from '@/lib/intelligence';
import { creditedArticleAddress, correctedAddress, inReportWindow, isCorrection, reportAddress, reportDay, reportOrder, sameCorrectionSubject } from '@/lib/market-story/distinct-reports';
import { storiesOnce } from './one-story-once';
import { outletWords } from './outlet-name';

function article(raw?: string) {
  const url = reportAddress(raw);
  return url && !url.username && !url.password ? url : null;
}

function address(item: IntelligenceItem) {
  const url = article(item.sourceUrl);
  if (!url) return null;
  const child = correctedAddress(url, item.headline, item.tickers);
  return { href: child?.href ?? url.href, query: child?.direct === false };
}

function revision(a: IntelligenceItem, b: IntelligenceItem) {
  if (a === b || a.sourceName !== b.sourceName ||
      !(isCorrection(a.headline, a.tickers) || isCorrection(b.headline, b.tickers))) return false;
  const first = address(a), second = address(b);
  if (!first || !second || first.href !== second.href) return false;
  return (!first.query && !second.query) || sameCorrectionSubject(a.headline, b.headline, a.tickers);
}

const scope = (item: IntelligenceItem) => JSON.stringify([...item.tickers].sort());
const published = (item: IntelligenceItem) => reportOrder(item.publishedAt);

function attribution(item: IntelligenceItem, related: IntelligenceItem[]) {
  const time = published(item);
  const updates = related.filter(e => revision(item, e));
  if (updates.some(e => isCorrection(e.headline, e.tickers) && published(e) > time)) return 'Superseded';
  if (updates.some(e => published(e) === time)) return 'Disputed';
  if (isCorrection(item.headline, item.tickers)) return 'Correction';
  const original = creditedArticleAddress(item.originalUrl);
  const own = article(item.sourceUrl);
  if (original && own) return original.href === own.href ? 'Original article' : 'Syndicated copy';
  if (own && related.some(other => creditedArticleAddress(other.originalUrl)?.href === own.href)) return 'Credited original';
  if (item.summary?.length >= 80 && item.summary !== item.headline &&
      related.some(other => other.headline === item.headline && other.summary === item.summary && published(other) < time)) return 'Matching text';
  return 'Report';
}

/** Reuse the list's groups. Earlier publication alone cannot establish authorship. */
export function development(item: IntelligenceItem, feed: IntelligenceItem[], feedReadAt?: string | null) {
  const read = (entry: IntelligenceItem) => entry.sourceReadAt && reportOrder(entry.sourceReadAt) ? entry.sourceReadAt : feedReadAt;
  const byId = new Map(feed.filter(e => scope(e) === scope(item)).map(e => [e.id, e]));
  byId.set(item.id, item);
  const entries = [...byId.values()].filter(e => inReportWindow(e.publishedAt, e.publishedAt, read(e)));
  const group = storiesOnce(entries).groups.find(g => g.primary.id === item.id ||
    g.headlineLinks.some(l => l.url === item.sourceUrl && l.publishedAt === item.publishedAt));
  const origin = creditedArticleAddress(item.originalUrl)?.href;
  const target = origin ?? article(item.sourceUrl)?.href;
  const related = entries.filter(e => e === item || e === group?.primary ||
    group?.headlineLinks.some(l => l.url === e.sourceUrl && l.publishedAt === e.publishedAt) ||
    revision(item, e) || (target && creditedArticleAddress(e.originalUrl)?.href === target) ||
    (origin && article(e.sourceUrl)?.href === origin));

  const sameDayUpdates = new Map<string, string>();
  const steps = related.flatMap(e => {
    const kind = attribution(e, related);
    const withheld = kind === 'Superseded' || kind === 'Disputed';
    const row = {
      id: e.id, at: e.publishedAt, dayOnly: false, kind, outlet: outletWords(e),
      title: withheld ? 'Wording withheld' : e.headline, url: e.sourceUrl,
    };
    if (withheld) return [row];
    const steps = [row];
    const step = (at: string | undefined, label: string, title: string) => {
      if (!at || !reportOrder(at) || !inReportWindow(at, e.publishedAt, read(e))) return;
      steps.push({ ...row, id: e.id + '-' + label, kind: label, title, at });
    };
    if (e.eventAt && reportOrder(e.eventAt) && reportOrder(e.eventAt) <= published(e)) {
      steps.push({ ...row, id: e.id + '-event', kind: 'Event', title: 'Reported event time', at: e.eventAt });
    } else {
      const day = reportDay(e.eventAt);
      if (day && day <= e.publishedAt.slice(0, 10)) {
        steps.push({ ...row, id: e.id + '-event', kind: 'Event', title: 'Reported event date', at: day, dayOnly: true });
      }
    }
    const updateDay = reportDay(e.publisherUpdatedAt);
    if (updateDay && inReportWindow(updateDay, e.publishedAt, read(e))) {
      const id = e.id + '-publisher-update';
      // A day-only update cannot precede its own report. Keep the displayed day unaltered.
      if (updateDay === published(e).slice(0, 10)) sameDayUpdates.set(id, published(e));
      steps.push({ ...row, id, kind: 'Publisher update', title: 'Article updated', at: updateDay, dayOnly: true });
    } else {
      step(e.publisherUpdatedAt, 'Publisher update', 'Article updated');
    }
    step(e.editSeenAt, 'Edit observed', 'Lyra first saw a change');
    return steps;
  });
  const order = (entry: (typeof steps)[number]) => entry.dayOnly ? sameDayUpdates.get(entry.id) ?? entry.at : reportOrder(entry.at);
  return steps.sort((a, b) => order(a).localeCompare(order(b)) || a.id.localeCompare(b.id));
}
