/** Match display copies only. A shared ticker or similar prose is never enough to infer the same event. */
interface Report {
  title: string;
  url?: string | null;
  publishedAt: string;
  symbols: string[];
  official?: boolean;
}

const COPY_WINDOW_MS = 6 * 60 * 60 * 1000;

/** Comparison only. The reader always opens the original address, with its query and fragment intact. */
function address(report: Report): URL | null {
  if (!report.url) return null;
  try {
    const url = new URL(report.url);
    if (!/^https?:$/.test(url.protocol)) return null;
    for (const key of Array.from(url.searchParams.keys())) {
      if (/^(utm_.+|fbclid|gclid|msclkid|mc_cid|mc_eid)$/i.test(key)) url.searchParams.delete(key);
    }
    // Live blogs and hash-routed pages can put the actual story id after '#'.
    if (/^#(share$|:~:text=)/i.test(url.hash)) url.hash = '';
    url.pathname = url.pathname.replace(/\/$/, '');
    // A homepage alone cannot identify an article.
    return url.pathname === '/' && !url.search && !url.hash ? null : url;
  } catch {
    return null;
  }
}

/** The publisher explicitly labels a correction and gives it a child URL of the original article. */
function correctedAddress(url: URL, title: string): string | null {
  if (!/\b(corrected|correction|corrects)\s*[:\-–—]/i.test(title) || !/^\/.+\/[^/]+\/correction$/i.test(url.pathname)) return null;
  const parent = new URL(url);
  parent.pathname = parent.pathname.slice(0, parent.pathname.lastIndexOf('/'));
  return parent.href;
}

function titleKey(title: string): string {
  // Keep signs, decimals, dates, questions, currencies and word order.
  return title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.!]$/, '');
}

/** Newest first, after the caller has filtered out irrelevant or late reports. Never edit a retained record. */
export function distinctReports<T>(items: readonly T[], describe: (item: T) => Report, limit = Infinity): T[] {
  const selected: T[] = [];
  const links = new Set<string>();
  const titles = new Map<string, { time: number; url: URL; title: string }[]>();
  const newest = items.map((item) => {
    const report = describe(item);
    return { item, report, time: Date.parse(report.publishedAt) };
  }).sort((a, b) => b.time - a.time);

  for (const { item, report, time } of newest) {
    const url = address(report);
    if (url && Number.isFinite(time)) {
      const scope = JSON.stringify([...report.symbols].sort());
      if (links.has(scope + url.href)) continue;
      const title = titleKey(report.title);
      const key = scope + title;
      const previous = titles.get(key) ?? [];
      if (!report.official && title) {
        // A short generic announcement may cover many different filings. Only treat a short
        // title as a copy when the same publisher changed the typography of its own headline.
        const detailed = title.split(' ').length >= 6;
        if (previous.some((other) => {
          if (other.time - time > COPY_WINDOW_MS) return false;
          if (other.url.origin === url.origin) {
            // Different query IDs or anchors on the same page can be different articles.
            return other.url.pathname !== url.pathname && other.title !== report.title;
          }
          return detailed;
        })) continue;
        previous.push({ time, url, title: report.title });
        titles.set(key, previous);
        const corrected = correctedAddress(url, report.title);
        if (corrected) links.add(scope + corrected);
      }
      links.add(scope + url.href);
    }
    selected.push(item);
    if (selected.length >= limit) break;
  }
  return selected;
}
